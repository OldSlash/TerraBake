//! The allocator of the browser build with threads. The C library of the target has one lock for
//! the whole memory, at which threads that allocate often wait for each other. Here each thread
//! keeps the small blocks it frees and takes from them again without the lock.
use std::{
    alloc::{GlobalAlloc, Layout, System},
    arch::wasm32::memory_size,
    cell::Cell,
    ptr::null_mut,
};

/// The largest block that is kept, in bytes: 4 sizes between each power of two and the next.
const LARGEST: usize = 32 << 10;
/// The alignment of every block of the C library.
const ALIGN: usize = 8;
const SIZES: usize = 48;
/// The bytes of one size a thread keeps before it gives half of them back.
const KEPT: usize = 128 << 10;

/// The place of a size among those kept, and the bytes its blocks have.
fn size_of(bytes: usize) -> (usize, usize) {
    if bytes <= 32 {
        let n = bytes.div_ceil(8).max(1);
        return (n - 1, n * 8);
    }
    // the power of two below, and how many quarters of it are added
    let power = (bytes - 1).ilog2() as usize;
    let quarter = 1 << (power - 2);
    let quarters = (bytes - (1 << power)).div_ceil(quarter);
    let place = 4 * (power - 5) + quarters + 3;
    (place, (1 << power) + quarters * quarter)
}

/// The free blocks of one size, each holding the address of the next, and their number.
struct Free(Cell<*mut u8>, Cell<usize>);
thread_local! {
    // nothing to drop: the threads of the module live as long as it does
    static FREE: [Free; SIZES] = const { [const { Free(Cell::new(null_mut()), Cell::new(0)) }; SIZES] };
}

/// `block` of `bytes` bytes, once this thread knows the memory it lies in. When a thread makes the
/// shared memory larger, V8 tells the others at their next call or turn of a loop. Until then
/// `memory.copy` and `memory.fill` stop at the old end, and a block another thread made room for
/// can be in use before.
fn known(block: *mut u8, bytes: usize) -> *mut u8 {
    if !block.is_null() {
        // in pages, since 4 GB is a number too large for an address
        let last = (block as usize + (bytes - 1)) >> 16;
        while last >= memory_size::<0>() {
            std::thread::yield_now();
        }
    }
    block
}

pub struct Kept;
impl Kept {
    fn keeps(layout: Layout) -> bool {
        layout.size() <= LARGEST && layout.align() <= ALIGN
    }
}
// SAFETY: a block of up to `LARGEST` bytes is one of `System` with the rounded size of its place, whoever
// allocated it, and is in one list or in use, never both; every other call is `System`'s.
unsafe impl GlobalAlloc for Kept {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        if !Self::keeps(layout) {
            return known(unsafe { System.alloc(layout) }, layout.size());
        }
        let (place, bytes) = size_of(layout.size());
        FREE.with(|free| {
            let Free(first, count) = &free[place];
            let block = first.get();
            if block.is_null() {
                let rounded = unsafe { Layout::from_size_align_unchecked(bytes, ALIGN) };
                return known(unsafe { System.alloc(rounded) }, bytes);
            }
            first.set(unsafe { block.cast::<*mut u8>().read() });
            count.set(count.get() - 1);
            block
        })
    }
    unsafe fn dealloc(&self, block: *mut u8, layout: Layout) {
        if !Self::keeps(layout) {
            return unsafe { System.dealloc(block, layout) };
        }
        let (place, bytes) = size_of(layout.size());
        let rounded = unsafe { Layout::from_size_align_unchecked(bytes, ALIGN) };
        FREE.with(|free| {
            let Free(first, count) = &free[place];
            unsafe { block.cast::<*mut u8>().write(first.get()) };
            first.set(block);
            count.set(count.get() + 1);
            if count.get() * bytes > KEPT {
                for _ in 0..count.get().div_ceil(2) {
                    let block = first.get();
                    unsafe {
                        first.set(block.cast::<*mut u8>().read());
                        System.dealloc(block, rounded);
                    }
                    count.set(count.get() - 1);
                }
            }
        })
    }
    unsafe fn realloc(&self, block: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        let new = unsafe { Layout::from_size_align_unchecked(size, layout.align()) };
        // `System.realloc` would copy into a new block before `known` sees it
        if Self::keeps(layout) && Self::keeps(new) && size_of(layout.size()) == size_of(size) {
            return block;
        }
        unsafe {
            let to = self.alloc(new);
            if !to.is_null() {
                to.copy_from_nonoverlapping(block, layout.size().min(size));
                self.dealloc(block, layout);
            }
            to
        }
    }
}
