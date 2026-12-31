package com.lunatech.pointingpoker.actors

import io.circe.Json
import io.circe.syntax.*

import com.lunatech.pointingpoker.actors.RoomSnapshot.given

// A room's history as the wire carries it, encoded once per round and served to every pull.
final case class EncodedHistory(round: Int, json: String)

object EncodedHistory:
  def of(round: Int, history: Seq[Room.Entry]): EncodedHistory =
    val json = Json.obj("round" -> round.asJson, "entries" -> history.asJson)
    EncodedHistory(round, json.noSpaces)
