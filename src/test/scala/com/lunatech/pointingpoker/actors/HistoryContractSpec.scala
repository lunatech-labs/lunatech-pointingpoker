package com.lunatech.pointingpoker.actors

import java.nio.file.{Files, Path, Paths}

import scala.jdk.CollectionConverters.*

import org.scalatest.BeforeAndAfterAll
import org.scalatest.matchers.must
import org.scalatest.wordspec.AnyWordSpec

class HistoryContractSpec extends AnyWordSpec with must.Matchers with BeforeAndAfterAll:

  // Its own directory, so neither contract spec empties the other's files.
  private val contractDir: Path = Paths.get("target", "contract-history")

  // Emptied once before any case, so a state removed from this spec leaves no file behind.
  override def beforeAll(): Unit =
    Files.createDirectories(contractDir)
    Files.list(contractDir).iterator().asScala.foreach(Files.delete)

  private val states: List[(String, EncodedHistory)] = List(
    "history" -> EncodedHistory.of(
      3,
      List(
        Room.Entry("PP-1", Room.Outcome.Estimate("8")),
        Room.Entry("", Room.Outcome.Parked)
      )
    )
  )

  "The history contract" should {
    for (name, history) <- states do
      s"write a representative history for $name" in
        Files.writeString(contractDir.resolve(s"$name.json"), history.json)
  }
end HistoryContractSpec
