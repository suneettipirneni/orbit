import Foundation
import Testing
@testable import OrbitAnki

struct RelayEncodingTests {
    private let hex = "000102030405060708090a0b0c0dfeff"
    private let base64 = "AAECAwQFBgcICQoLDA3+/w=="

    @Test func canonicalPacketBytesRoundTrip() throws {
        #expect(try RelayEncoding.pack(hex) == base64)
        #expect(try RelayEncoding.unpack(base64) == hex)
        #expect(throws: OrbitError.self) { try RelayEncoding.unpack(base64, limit: 30) }
        #expect(throws: OrbitError.self) { try RelayEncoding.unpack("AA==\n") }
        #expect(throws: OrbitError.self) { try RelayEncoding.pack("abcd00z1") }
    }
}
