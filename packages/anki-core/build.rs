fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("ios")
        || std::env::var_os("CARGO_FEATURE_SWIFT_HOST").is_some()
    {
        return;
    }
    napi_build::setup();
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rustc-cdylib-link-arg=-Wl,-install_name,@rpath/orbit-anki.node");
    }
}
