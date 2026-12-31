package com.lunatech.pointingpoker.actors

import io.circe.Json
import io.circe.parser.parse
import io.circe.syntax.*
import org.scalatest.matchers.must
import org.scalatest.wordspec.AnyWordSpec

import com.lunatech.pointingpoker.actors.RoomSnapshot.given

class EncodedHistorySpec extends AnyWordSpec with must.Matchers:

  "EncodedHistory.of" should {
    "carry the round and the entries oldest first, tagged as the snapshot's history" in {
      val entries = List(
        Room.Entry("PP-1", Room.Outcome.Estimate("3")),
        Room.Entry("PP-2", Room.Outcome.Parked)
      )

      val encoded = EncodedHistory.of(3, entries)

      encoded.round mustBe 3
      parse(encoded.json) mustBe Right(
        Json.obj("round" -> 3.asJson, "entries" -> entries.asJson)
      )
    }

    "give an empty history as an empty array" in {
      parse(EncodedHistory.of(1, Nil).json) mustBe parse("""{"round":1,"entries":[]}""")
    }
  }
end EncodedHistorySpec
