// swift-tools-version: 6.0
import PackageDescription

// Runs the collection tests without building React Native or loading a JS bundle.
// The Expo app itself links this code through OrbitAnki.podspec.
let package = Package(
    name: "OrbitAnki",
    platforms: [.iOS(.v18), .macOS(.v15)],
    products: [.library(name: "OrbitAnki", targets: ["OrbitAnki"])],
    targets: [
        .systemLibrary(name: "COrbit", path: "COrbit"),
        .target(
            name: "OrbitAnki",
            dependencies: ["COrbit"],
            path: "ios",
            exclude: ["OrbitAnki.podspec", "OrbitAnkiModule.swift", "CardSearchView.swift", "ReviewKeysView.swift", "Orbit.h"],
            linkerSettings: [
                .linkedFramework("Security"), .linkedFramework("SystemConfiguration"),
                .linkedLibrary("iconv"), .linkedLibrary("c++"), .linkedLibrary("z"),
            ]
        ),
        .testTarget(name: "CollectionTests", dependencies: ["OrbitAnki"], path: "tests"),
    ]
)
