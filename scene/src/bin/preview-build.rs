//! Build an isolated, fixed simulator target. Never execute build scripts, plugins,
//! manifests or settings from an imported project. No host executable is produced.
use std::{
    env, fs,
    path::{Path, PathBuf},
    process::{Command, ExitCode},
    thread,
};

const SDK: &str = "iphonesimulator";
type Build<T = ()> = Result<T, String>;

fn deployment(input: &str) -> Build<&str> {
    let parts: Vec<_> = input.split('.').collect();
    if !(2..=3).contains(&parts.len())
        || parts.iter().any(|p| {
            p.is_empty() || p.len() > 2 || !p.bytes().all(|n| n.is_ascii_digit())
        })
        || parts[0].parse::<u8>().unwrap_or(0) < 17
    {
        return Err("Invalid iOS deployment version".into());
    }
    Ok(input)
}

fn tool(name: &str) -> Command {
    let mut command = Command::new("/usr/bin/xcrun");
    command.args(["--sdk", SDK, name]);
    command
}

fn check(command: &mut Command) -> Build {
    let result = command.status().map_err(|e| e.to_string())?;
    if result.success() {
        Ok(())
    } else {
        Err(format!("Build failed ({result})"))
    }
}

fn module_name(folder: &str, index: usize) -> Build<&str> {
    let name = folder.strip_prefix(&format!("{index:02}.")).unwrap_or_default();
    if index >= 24
        || name.len() > 64
        || (name != "_NumericsShims" && !name.as_bytes().first().is_some_and(u8::is_ascii_alphabetic))
        || !name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
    {
        return Err("Invalid local Swift module".into());
    }
    Ok(name)
}

// The importer stages selected Swift sources in dependency order. Keep
// module interfaces and objects private to this one temporary build.
fn modules(stage: &Path, target: &str, version: &str, swiftc: &mut Command) -> Build {
    let libraries = stage.join("Libraries");
    if !libraries.is_dir() {
        return Ok(());
    }
    let list = |root: &Path| -> Build<Vec<PathBuf>> {
        let mut paths = fs::read_dir(root)
            .map_err(|e| e.to_string())?
            .map(|f| f.map(|item| item.path()))
            .collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?;
        paths.sort();
        Ok(paths)
    };
    let out = stage.join("Modules");
    fs::create_dir(&out).map_err(|e| e.to_string())?;
    swiftc.arg("-I").arg(&out);
    let system = stage.join("SystemModules");
    let system = system.is_dir().then_some(system);
    if let Some(path) = &system {
        swiftc.arg("-I").arg(path);
    }
    for (index, folder) in list(&libraries)?.iter().enumerate() {
        let name = module_name(folder.file_name().and_then(|p|p.to_str()).unwrap_or_default(), index)?;
        if folder.is_symlink() || !folder.is_dir() {
            return Err("Invalid Swift module folder".into());
        }
        let mut sources = list(folder)?;
        if sources.is_empty() || sources.iter().any(|p| p.is_symlink() || !p.is_file() || p.extension().and_then(|s|s.to_str()) != Some("swift")) {
            return Err("Expected only Swift sources in local libraries".into());
        }
        let object = out.join(format!("{name}.o"));
        let catalogs = stage.join("ResourceCatalogs").join(name);
        let assets = catalogs.join("Assets.xcassets");
        let bundle = stage.join("Pocket.app").join(format!("Pocket.{name}.bundle"));
        if catalogs.is_dir() {
            fs::create_dir(&bundle).map_err(|e| e.to_string())?;
        }
        thread::scope(|scope| -> Build {
            // The resource pass may compress hundreds of PNGs. Only the
            // declarations are a prerequisite of the Swift compiler.
            let resources = scope.spawn(|| -> Build {
                if assets.is_dir() {
                    check(&mut catalog_command(&assets, &bundle, version))?;
                }
                compile_strings(&catalogs, &bundle)
            });
            if assets.is_dir() {
                let identifier = format!("org.pocketswift.resources.{}", name.replace('_', "-"));
                let symbols = catalogs.join("GeneratedAssetSymbols.swift");
                asset_symbols(&assets, &bundle, version, &identifier, &symbols)?;
                if symbols.is_file() {
                    qualify_resources(&symbols)?;
                    sources.push(symbols);
                }
            }
            let mut library = tool("swiftc");
            if let Some(path) = &system {
                library.arg("-I").arg(path);
                if name == "GRDB" {
                    library.args(["-D", "SQLITE_ENABLE_FTS5"]);
                }
            }
            check(library.args(["-target",target,"-swift-version","5","-D","DEBUG",
                "-D","SWIFT_PACKAGE","-parse-as-library",
                "-whole-module-optimization","-Onone","-emit-module","-module-name",name,
                "-emit-module-path"]).arg(out.join(format!("{name}.swiftmodule"))).arg("-I").arg(&out)
                .arg("-c").args(sources).arg("-o").arg(&object))?;
            resources.join().map_err(|_| "Library resource compilation interrupted")?
        })?;
        swiftc.arg(&object);
    }
    Ok(())
}

fn shaders(sources: &[PathBuf], stage: &Path, bundle: &Path, version: &str) -> Build {
    if sources.is_empty() {
        return Ok(());
    }
    let mut linker = tool("metallib");
    for (index, file) in sources.iter().enumerate() {
        let air = stage.join(format!("shader{index}.air"));
        check(
            tool("metal")
                .args(["-target", &format!("air64-apple-ios{version}-simulator"), "-c"])
                .arg(file)
                .arg("-o")
                .arg(&air),
        )?;
        linker.arg(air);
    }
    check(linker.arg("-o").arg(bundle.join("default.metallib")))
}

fn catalog_command(assets: &Path, bundle: &Path, version: &str) -> Command {
    let mut command = tool("actool");
    command.arg(assets).arg("--compile").arg(bundle).args([
        "--platform",
        SDK,
        "--target-device",
        "iphone",
        "--target-device",
        "ipad",
        "--minimum-deployment-target",
        version,
        "--output-format",
        "human-readable-text",
    ]);
    command
}

fn compile_strings(folder: &Path, bundle: &Path) -> Build {
    if !folder.is_dir() {
        return Ok(());
    }
    for entry in fs::read_dir(folder).map_err(|e| e.to_string())? {
        let path = entry.map_err(|e| e.to_string())?.path();
        if path.extension().is_some_and(|ext| ext == "xcstrings") && path.is_file() {
            check(tool("xcstringstool").arg("compile").arg(path)
                .arg("--output-directory").arg(bundle))?;
        }
    }
    Ok(())
}

fn asset_symbols(assets: &Path, bundle: &Path, version: &str, id: &str, file: &Path) -> Build {
    let extensions = if file.with_file_name("NoAssetExtensions").is_file() { "NO" } else { "YES" };
    check(catalog_command(assets, bundle, version)
        .args(["--bundle-identifier", id,
            "--generate-swift-asset-symbol-extensions", extensions,
            "--generate-swift-asset-symbols"])
        .arg(file)
        .arg("--generate-asset-symbol-index")
        .arg(file.with_file_name("AssetSymbolIndex.plist")))
}

// actool emits .init(.name). An app may also overload Color.init or
// Image.init with an enum carrying the same case. Resolve the SDK's own
// resource reference explicitly, without touching any imported Swift.
fn qualify_resources(path: &Path) -> Build {
    let source = fs::read_to_string(path).map_err(|e| e.to_string())?;
    let qualified = source
        .replace(": SwiftUI.Color { .init(.", ": SwiftUI.Color { .init(DeveloperToolsSupport.ColorResource.")
        .replace(": SwiftUI.Image { .init(.", ": SwiftUI.Image { .init(DeveloperToolsSupport.ImageResource.");
    if qualified != source {
        fs::write(path, qualified).map_err(|e| e.to_string())?;
    }
    Ok(())
}

// Only validated, current model XML reaches this directory. Ask the SDK to
// generate its own managed classes and resource, independently of Xcode's
// project build phases. No imported source or binary is run on the host.
fn data_models(stage: &Path, bundle: &Path, version: &str) -> Build<Vec<PathBuf>> {
    let inputs = stage.join("Models");
    let mut generated = Vec::new();
    if !inputs.is_dir() {
        return Ok(generated);
    }
    let result = Command::new("/usr/bin/xcrun")
        .args(["--sdk", SDK, "--show-sdk-path"])
        .output()
        .map_err(|e| e.to_string())?;
    if !result.status.success() {
        return Err("Missing iOS Simulator SDK for Core Data".into());
    }
    let sdk = String::from_utf8(result.stdout).map_err(|e| e.to_string())?;
    for (index, item) in fs::read_dir(inputs).map_err(|e| e.to_string())?.enumerate() {
        let entry = item.map_err(|e| e.to_string())?;
        let model = entry.path();
        if index >= 8 || !entry.file_type().map_err(|e| e.to_string())?.is_dir()
            || model.extension().and_then(|s| s.to_str()) != Some("xcdatamodel")
            || !model.join("contents").is_file()
        {
            return Err("Expected an Xcode data model".into());
        }
        let output = stage.join(format!("GeneratedModel{index}"));
        fs::create_dir(&output).map_err(|e| e.to_string())?;
        let resource = bundle.join(entry.file_name()).with_extension("mom");
        for (action, target) in [("compile", &resource), ("generate", &output)] {
            check(tool("momc")
                .arg(format!("--sdkroot={}", sdk.trim()))
                .args(["--iphoneos-deployment-target", version, "--action", action,
                       "--module", "Pocket", "--swift-version", "5.0"])
                .arg(&model)
                .arg(target))?;
        }
        for source in fs::read_dir(&output).map_err(|e| e.to_string())? {
            let source = source.map_err(|e| e.to_string())?;
            if source.file_type().map_err(|e| e.to_string())?.is_file()
                && source.path().extension().and_then(|s| s.to_str()) == Some("swift")
            {
                generated.push(source.path());
            }
        }
    }
    generated.sort();
    Ok(generated)
}

// Compile WidgetKit's independent @main from a fixed directory. An app
// and extension may share Swift files but never the same link invocation.
fn activity_extension(stage: &Path, bundle: &Path, symbols: &Path, target: &str) -> Build {
    let sources = stage.join("ActivitySources");
    let product = bundle.join("PlugIns/PocketActivities.appex");
    fs::create_dir_all(&product).map_err(|e| e.to_string())?;
    let mut swift = Vec::new();
    for item in fs::read_dir(sources).map_err(|e| e.to_string())? {
        let path = item.map_err(|e| e.to_string())?.path();
        if !path.extension().is_some_and(|v| v == "swift") {
            return Err("Expected Swift sources for Live Activity".into());
        }
        swift.push(path);
    }
    swift.sort();
    if symbols.is_file() {
        swift.push(symbols.to_path_buf());
    }
    check(
        tool("swiftc")
            .args([
                "-target", target, "-module-name", "PocketActivities",
                "-application-extension", "-parse-as-library", "-swift-version", "5",
                "-D", "DEBUG", "-whole-module-optimization", "-Onone",
            ])
            .args(swift)
            .arg("-o")
            .arg(product.join("PocketActivities")),
    )
}

fn build(stage: &Path) -> Build {
    let arg = env::args().nth(2);
    let version = deployment(arg.as_deref().unwrap_or("17.0"))?;
    let target = format!("arm64-apple-ios{version}-simulator");
    let sources = stage.join("Sources");
    let mut swift = Vec::new();
    let mut metal = Vec::new();
    for item in fs::read_dir(sources).map_err(|e| e.to_string())? {
        let path = item.map_err(|e| e.to_string())?.path();
        match path.extension().and_then(|ext| ext.to_str()) {
            Some("swift") => swift.push(path),
            Some("metal") => metal.push(path),
            _ => return Err("Unsupported source type".into()),
        }
    }
    if swift.is_empty() {
        return Err("Add at least one .swift file".into());
    }
    swift.sort();
    metal.sort();
    let bundle = stage.join("Pocket.app");
    fs::create_dir(&bundle).map_err(|e| e.to_string())?;
    fs::write(
        bundle.join("Info.plist"),
        include_str!("../../../native/Info.plist")
            .replace("<string>17.0</string>", &format!("<string>{version}</string>")),
    )
    .map_err(|e| e.to_string())?;
    let assets = stage.join("Assets.xcassets");
    let symbols = stage.join("GeneratedAssetSymbols.swift");
    thread::scope(|scope| {
        let models = scope.spawn(|| data_models(stage, &bundle, version));
        let catalog = scope.spawn(|| {
            if !assets.is_dir() {
                return Ok(());
            }
            check(&mut catalog_command(&assets, &bundle, version))
        });
        // actool's symbol and resource passes are independent. Only the
        // generated declarations must be ready before compiling Swift.
        let declarations = scope.spawn(|| {
            if !assets.is_dir() {
                return Ok(());
            }
            asset_symbols(&assets, &bundle, version, "org.pocketswift.preview", &symbols)
        });
        let library = scope.spawn(|| shaders(&metal, stage, &bundle, version));
        let localizations = scope.spawn(|| compile_strings(stage, &bundle));
        let observer = stage.join("Ready.o");
        let observer_source = stage.join("Ready.m");
        fs::write(&observer_source, include_bytes!("../../../native/Ready.m"))
            .map_err(|error| error.to_string())?;
        check(
            tool("clang")
                .args([
                    "-target",
                    &target,
                    "-fmodules",
                    "-fblocks",
                    "-fobjc-arc",
                    "-O2",
                    "-c",
                ])
                .arg(&observer_source)
                .arg("-o")
                .arg(&observer),
        )?;
        let mut swiftc = tool("swiftc");
        swiftc.args([
            "-target",
            &target,
            "-module-name",
            "Pocket",
            "-swift-version",
            if stage.join("swift6").is_file() { "6" } else { "5" },
            "-D",
            "DEBUG",
            "-whole-module-optimization",
            "-Onone",
        ]);
        // A pasted SwiftUI target can have a file called main.swift and an
        // explicit @main, including one supplied for a standalone View.
        if !swift.iter().any(|p| p.ends_with("main.swift"))
            || swift.iter().any(|p| {
                fs::read_to_string(p)
                    .is_ok_and(|s| s.contains("@main") || s.contains("@UIApplicationMain"))
            })
        {
            swiftc.arg("-parse-as-library");
        }
        // Only the app receives its default isolation. Frameworks, extensions
        // and build tools keep their independent concurrency model.
        if stage.join("main-actor").is_file() {
            swiftc.args(["-default-isolation", "MainActor"]);
        }
        modules(stage, &target, version, &mut swiftc)?;
        declarations
            .join()
            .map_err(|_| "Asset symbol generation interrupted")??;
        if symbols.is_file() {
            qualify_resources(&symbols)?;
            swiftc.arg(&symbols);
        }
        let extension = stage.join("ActivitySources").is_dir().then(|| {
            scope.spawn(|| activity_extension(stage, &bundle, &symbols, &target))
        });
        swiftc.args(models.join().map_err(|_| "Core Data generation interrupted")??);
        let application = check(
            swiftc
                .args(&swift)
                .arg(&observer)
                .args(["-framework", "UIKit", "-framework", "QuartzCore"])
                .arg("-o")
                .arg(bundle.join("Pocket")),
        );
        library
            .join()
            .map_err(|_| "Metal compilation interrupted")??;
        localizations.join().map_err(|_|"String catalog compilation interrupted")??;
        catalog
            .join()
            .map_err(|_| "Asset compilation interrupted")??;
        if let Some(extension) = extension {
            extension.join().map_err(|_| "Live Activity build interrupted")??;
            let assets = bundle.join("Assets.car");
            if assets.is_file() {
                fs::copy(assets, bundle.join("PlugIns/PocketActivities.appex/Assets.car"))
                    .map_err(|e| e.to_string())?;
            }
        }
        application
    })
}

fn main() -> ExitCode {
    let result = env::args_os()
        .nth(1)
        .ok_or_else(|| "Missing build directory".to_string())
        .and_then(|path| fs::canonicalize(path).map_err(|e| e.to_string()))
        .and_then(|dir| build(&dir));
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("{error}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_staged_module_order_and_names() {
        assert_eq!(module_name("01.Core_2",1),Ok("Core_2"));
        assert_eq!(module_name("01._NumericsShims",1),Ok("_NumericsShims"));
        assert!(module_name("01._Concurrency",1).is_err());
        for name in ["00.Core","01.","01.x.y","01.2A","01.-o","01.abc/other","01.a\nb"] {
            assert!(module_name(name,1).is_err());
        }
        assert!(module_name("24.Feature",24).is_err());
    }

    #[test]
    fn simulator_accepts_only_numeric_deployment_versions() {
        for good in ["17.0", "18.2.1", "26.1"] {
            assert_eq!(deployment(good), Ok(good));
        }
        for bad in ["16.3", "17", "17.", "17.0 -v", "$(SDKROOT)", "26.1\n", "26.100"] {
            assert!(deployment(bad).is_err());
        }
    }
}
