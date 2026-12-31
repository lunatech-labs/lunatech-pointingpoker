package com.lunatech.pointingpoker.actors

import io.circe.{Encoder, Json}
import io.circe.generic.semiauto.deriveEncoder
import io.circe.syntax.*

// A room's history as the wire carries it, encoded once per round and served to every pull.
final case class EncodedHistory(round: Int, json: String)

object EncodedHistory:
  // Explicit tags rather than toString: renaming a case must not rename the wire.
  given Encoder[Room.Outcome] = Encoder.instance {
    case Room.Outcome.Estimate(value) =>
      Json.obj("type" -> Json.fromString("Estimate"), "value" -> Json.fromString(value))
    case Room.Outcome.Parked => Json.obj("type" -> Json.fromString("Parked"))
  }

  given Encoder[Room.Entry] = deriveEncoder[Room.Entry]

  def of(round: Int, history: Seq[Room.Entry]): EncodedHistory =
    val json = Json.obj("round" -> round.asJson, "entries" -> history.asJson)
    EncodedHistory(round, json.noSpaces)
end EncodedHistory
