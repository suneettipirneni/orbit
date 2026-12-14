import Foundation
import Testing
@testable import OrbitAnki

struct CapacityTests {
    @Test func serverStoragePausePreservesLocalCountsAcrossTheBridge() throws {
        let url = try #require(URL(string: "https://example.test/v1/changes"))
        let reply = try #require(HTTPURLResponse(url: url, statusCode: 507, httpVersion: nil, headerFields: nil))
        do {
            try RelayError.checkAccess(reply)
            Issue.record("A full server must pause the session before decoding any response body.")
        } catch let error as RelayError {
            // The server knows nothing about the second answer saved
            // while the first upload was in flight. Use the phone's counts.
            let status: Object = ["cursor": 41, "pending": 2, "conflicts": 1, "seedRemaining": 3]
            let progress = try OrbitProgress.paused(error, status)
            #expect(progress.cursor == 41 && progress.pending == 2 && progress.conflicts == 1)
            #expect(!progress.changed && !progress.more && progress.seedRemaining == 3)
            let data = try JSONEncoder().encode(progress)
            let bridge = try #require(JSONSerialization.jsonObject(with: data) as? Object)
            #expect(bridge["serverStorageFull"] as? Bool == true)
            #expect(bridge["accessDenied"] == nil)
        }
        let unavailable = try #require(HTTPURLResponse(url: url, statusCode: 503, httpVersion: nil, headerFields: nil))
        try RelayError.checkAccess(unavailable)
    }
}
