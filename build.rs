fn main() {
    let arrow = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(".tools/arrow/pyarrow");
    assert!(
        arrow.join("parquet.lib").exists(),
        "Run tools/get-native-deps.ps1 first"
    );
    println!("cargo:rerun-if-changed=native/arrow_bridge.cpp");
    println!(
        "cargo:rerun-if-changed={}",
        arrow.join("parquet.lib").display()
    );
    cc::Build::new()
        .cpp(true)
        .std("c++20")
        .flag("/EHsc")
        .flag("/bigobj")
        .define("_ITERATOR_DEBUG_LEVEL", "0")
        .warnings(false)
        .include(arrow.join("include"))
        .file("native/arrow_bridge.cpp")
        .compile("arrow_bridge");
    println!("cargo:rustc-link-search=native={}", arrow.display());
    println!("cargo:rustc-link-lib=dylib=parquet");
    println!("cargo:rustc-link-lib=dylib=arrow");
}
