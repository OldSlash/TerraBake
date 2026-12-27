//! The pixels of an elevation tile as heights.
use super::*;

pub(super) fn decode(path: &Path, gsi: bool) -> Result<Vec<f32>> {
    let data = workers::read(path)?;
    let (pixels, size) = if data.starts_with(b"\x89PNG") {
        let mut dec = png::Decoder::new(Cursor::new(data));
        dec.set_transformations(png::Transformations::normalize_to_color8());
        let mut reader = dec.read_info()?;
        let n = reader.output_buffer_size().context("image size")?;
        ensure!(n <= 512 * 512 * 4, "invalid tile dimensions");
        let mut buf = vec![0; n];
        let info = reader.next_frame(&mut buf)?;
        ensure!(info.width == info.height, "non-square image");
        (buf, info.width)
    } else {
        let mut dec = image_webp::WebPDecoder::new(Cursor::new(data))?;
        let (x, y) = dec.dimensions();
        ensure!(x == y && x <= 512, "bad WebP dimensions");
        let mut buf = vec![0; dec.output_buffer_size().context("WebP size")?];
        dec.read_image(&mut buf)?;
        (buf, x)
    };
    ensure!(size == if gsi { 256 } else { 512 }, "wrong image size");
    let stride = pixels.len() / (size * size) as usize;
    Ok(pixels
        .chunks_exact(stride)
        .map(|p| {
            let x = if stride < 3 {
                p[0] as i32 * 65793
            } else {
                (p[0] as i32) * 65536 + (p[1] as i32) * 256 + p[2] as i32
            };
            if gsi {
                if x == 1 << 23 {
                    f32::NAN
                } else {
                    (((x << 8) >> 8) as f64 * 0.01) as f32
                }
            } else {
                x as f32 / 256. - 32768.
            }
        })
        .collect())
}
