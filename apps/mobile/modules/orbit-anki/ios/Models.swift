import Foundation

struct OrbitError: LocalizedError {
    let errorDescription: String?
    init(_ message: String) { errorDescription = message }
}
