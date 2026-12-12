// The C Data Interface transfers ownership of Arrow arrays without copying.
// Only this translation unit depends on the C++ ABI of the pinned writer.
#include <arrow/c/bridge.h>
#include <arrow/io/memory.h>
#include <arrow/table.h>
#include <arrow/util/key_value_metadata.h>
#include <parquet/arrow/writer.h>
#include <cstdio>
#include <stdexcept>

namespace {
template <typename T>
T checked(arrow::Result<T> r) {
    if (!r.ok()) throw std::runtime_error(r.status().ToString());
    return std::move(r).ValueUnsafe();
}

void checked(arrow::Status s) {
    if (!s.ok()) throw std::runtime_error(s.ToString());
}

template <typename F>
bool guard(char* error, F fn) noexcept {
    try {
        fn();
        return true;
    } catch (const std::exception& e) {
        std::snprintf(error, 1024, "%s", e.what());
    } catch (...) {
        std::snprintf(error, 1024, "Unknown Arrow exception");
    }
    return false;
}

struct Writer {
    bool sources;
    std::shared_ptr<arrow::Schema> schema;
    std::shared_ptr<arrow::ResizableBuffer> buffer = checked(arrow::AllocateResizableBuffer(4096));
    std::shared_ptr<arrow::io::BufferOutputStream> stream =
        std::make_shared<arrow::io::BufferOutputStream>(buffer);
    std::unique_ptr<parquet::arrow::FileWriter> file;
};
} // namespace

extern "C" Writer* cb_arrow_open(ArrowSchema* schema, int level, char* error) noexcept {
    std::unique_ptr<Writer> w;
    if (!guard(error, [&] {
        w = std::make_unique<Writer>();
        w->sources = !level;
        w->schema = checked(arrow::ImportSchema(schema));
        parquet::WriterProperties::Builder props;
        props.compression(parquet::Compression::ZSTD);
        // PyArrow keeps statistics in each page rather than a separate index.
        props.disable_write_page_index();
        // Source tables use PyArrow defaults. Map groups use explicit PLAIN.
        if (level) {
            props.disable_dictionary();
            props.compression_level(level);
            props.encoding(parquet::Encoding::PLAIN);
            props.enable_page_checksum();
        }
        parquet::ArrowWriterProperties::Builder options;
        options.store_schema();
        options.set_use_threads(false);
        w->file = checked(parquet::arrow::FileWriter::Open(
            *w->schema, arrow::default_memory_pool(), w->stream, props.build(), options.build()));
    })) return nullptr;
    return w.release();
}

// Each call writes one batch, or closes the file when batch is null.
// The returned slice remains valid until the next call or destruction.
extern "C" const uint8_t* cb_arrow_write(Writer* w, ArrowArray* batch, const char* key,
                                         const char* value, size_t* size, char* error) noexcept {
    if (!guard(error, [&] {
        if (batch) {
            auto rows = checked(arrow::ImportRecordBatch(batch, w->schema));
            auto table = checked(arrow::Table::FromRecordBatches(w->schema, {rows}));
            checked(w->file->WriteTable(*table, w->sources ? 1048576 : std::max<int64_t>(1, table->num_rows())));
        } else {
            if (key) checked(w->file->AddKeyValueMetadata(arrow::key_value_metadata({key}, {value})));
            checked(w->file->Close());
        }
        *size = checked(w->stream->Tell());
    })) return nullptr;
    return w->buffer->data();
}

extern "C" void cb_arrow_destroy(Writer* w) noexcept { delete w; }
