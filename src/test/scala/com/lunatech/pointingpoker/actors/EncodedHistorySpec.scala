package com.lunatech.pointingpoker.actors

import io.circe.parser.parse
import org.scalatest.matchers.must
import org.scalatest.wordspec.AnyWordSpec

class EncodedHistorySpec extends AnyWordSpec with must.Matchers:

  "EncodedHistory.of" should {
    "carry the round and the entries oldest first, each outcome tagged by its type" in {
      val entries = List(
        Room.Entry("PP-1", Room.Outcome.Estimate("3")),
        Room.Entry("PP-2", Room.Outcome.Parked)
      )

      val encoded = EncodedHistory.of(3, entries)

      encoded.round mustBe 3
      parse(encoded.json) mustBe parse(
        """{"round":3,"entries":[""" +
          """{"issue":"PP-1","outcome":{"type":"Estimate","value":"3"}},""" +
          """{"issue":"PP-2","outcome":{"type":"Parked"}}]}"""
      )
    }

    "give an empty history as an empty array" in {
      parse(EncodedHistory.of(1, Nil).json) mustBe parse("""{"round":1,"entries":[]}""")
    }
  }
end EncodedHistorySpec
