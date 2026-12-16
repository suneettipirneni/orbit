import Foundation
import Testing
@testable import OrbitAnki

@Test func hostedAccountKeepsCredentialAndCollectionOutOfBrowser() throws {
    let id = String(repeating: "a", count: 64)
    let token = String(repeating: "b", count: 64)
    let base = "https://sync.example.com"
    let url = try #require(URL(string: "\(base)/c/\(id)/v1/changes"))
    let link = OrbitLink(key: id, token: token, url: url)
    try link.validate()
    #expect(link.accountOrigin == base + "/")
    for path in ["/c/short/v1/changes", "/c/\(id)/v1/changes?token=x", "/c/\(id)/v1/other"] {
        let invalid = try #require(URL(string: base + path))
        #expect(throws: OrbitError.self) { try OrbitLink.validate(invalid, token: token) }
    }
}
