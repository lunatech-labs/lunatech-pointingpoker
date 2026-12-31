package com.lunatech.pointingpoker

import com.lunatech.pointingpoker.actors.Room
import com.lunatech.pointingpoker.slug.Slug
import sttp.capabilities.pekko.PekkoStreams
import sttp.model.StatusCode
import sttp.tapir.*
import sttp.tapir.generic.Configuration
import sttp.tapir.json.circe.*
import sttp.tapir.server.pekkohttp.PekkoServerSentEvents
import java.nio.charset.StandardCharsets

// Descriptions only, so the OpenAPI document can be generated without an actor system.
object Endpoints:

  val SessionCookieName = "session"

  // EventSource sets no headers, so the stream rides a text body tapir serialises for us.
  private val sseBody =
    streamTextBody(PekkoStreams)(CodecFormat.TextEventStream(), Some(StandardCharsets.UTF_8))
      .map(PekkoServerSentEvents.parseBytesToSSE)(PekkoServerSentEvents.serialiseSSEToBytes)

  // Mismatch, not Error: tapir answers an error with 400 but tries the next endpoint on a mismatch.
  private given Codec[String, Slug, CodecFormat.TextPlain] =
    Codec.string.mapDecode(raw =>
      Slug
        .parse(raw)
        .map(DecodeResult.Value(_))
        .getOrElse(DecodeResult.Mismatch("a room name", raw))
    )(_.raw)

  private val roomPath = "rooms" / path[Slug]("roomId")

  private val sessionIn = cookie[Option[String]](SessionCookieName)

  val createRoom = endpoint.post
    .in("create-room")
    .out(stringBody)
    .errorOut(statusCode(StatusCode.ServiceUnavailable))

  val join = endpoint.post
    .in(roomPath / "join")
    .in(sessionIn)
    .in(jsonBody[JoinRequest])
    .out(statusCode(StatusCode.NoContent))
    .out(setCookie(SessionCookieName))

  private given Codec[String, Room.ConnectionId, CodecFormat.TextPlain] =
    Codec.string.mapDecode(raw =>
      Room.ConnectionId
        .parse(raw)
        .map(DecodeResult.Value(_))
        .getOrElse(DecodeResult.Mismatch("a UUID", raw))
    )(_.raw)

  val events = endpoint.get
    .in(roomPath / "events")
    .in(query[Room.ConnectionId]("connectionId"))
    .in(sessionIn)
    .in(header[Option[String]]("X-Forwarded-Proto"))
    .out(sseBody)
    .out(header("Cache-Control", "no-cache"))
    // Proxies that buffer a response body turn SSE into batches or silence;
    // X-Accel-Buffering is nginx's opt-out and README records the rest.
    .out(header("X-Accel-Buffering", "no"))
    .errorOut(statusCode(StatusCode.Unauthorized))

  // Documents the history body, which the server sends already encoded.
  private case class History(round: Int, entries: List[Room.Entry])

  // Explicit component names, else tapir renames Choice's to Estimate1 and Parked1.
  private def recorded(name: Schema.SName) =
    Schema.SName("Recorded" + name.fullName.split('.').last)

  // Renames the subtypes and the mapping together, after derivation has set the type tags.
  private def recordedCases(schema: Schema[Room.Outcome]) = schema.schemaType match
    case cases: SchemaType.SCoproduct[Room.Outcome] @unchecked =>
      val subtypes = cases.subtypes.map(sub => sub.copy(name = sub.name.map(recorded)))
      val tags     = cases.discriminator.map(d =>
        d.copy(mapping = d.mapping.map((tag, ref) => tag -> SchemaType.SRef(recorded(ref.name))))
      )
      schema.copy(schemaType = SchemaType.SCoproduct(subtypes, tags)(cases.subtypeSchema))
    case _ => schema

  private val historySchema: Schema[History] =
    given Configuration        = Configuration.default.withDiscriminator("type")
    given Schema[Room.Outcome] = recordedCases(Schema.derived)
    given Schema[Room.Entry]   = Schema.derived
    // tapir leaves a list optional, yet the server always sends the entries.
    Schema.derived[History].modify(_.entries)(_.copy(isOptional = false))

  private val historyBody = stringBodyUtf8AnyFormat(
    Codec.string.format(CodecFormat.Json()).schema(historySchema.as[String])
  )

  val history = endpoint.get
    .in(roomPath / "history")
    .in(sessionIn)
    .out(historyBody)
    .out(header("Cache-Control", "no-store"))
    .errorOut(statusCode(StatusCode.Unauthorized))

  // Exhaustive, and the build makes a missed case fatal: every refusal has exactly one status.
  private def status(
      refusal: Room.Refusal | Room.VoteRefusal | Room.NextIssueRefusal
  ): StatusCode = refusal match
    case Room.NoSession       => StatusCode.Unauthorized
    case Room.NotAMember      => StatusCode.Forbidden
    case Room.RoundRevealed   => StatusCode.Conflict
    case Room.NotAVoter       => StatusCode.Conflict
    case Room.BlankEstimation => StatusCode.BadRequest
    case Room.RoundClosed     => StatusCode.Conflict

  // Built from the enums' values, so a new refusal cannot be left without a variant.
  private def errors[R <: Room.Refusal | Room.VoteRefusal | Room.NextIssueRefusal](
      refusals: Seq[R]
  ) =
    val variants = refusals.map(r => oneOfVariantSingletonMatcher(status(r))(r))
    oneOf[R](variants.head, variants.tail*)

  private val commandErrors   = errors(Room.Refusal.values.toSeq)
  private val voteErrors      = errors(Room.Refusal.values.toSeq ++ Room.VoteRefusal.values)
  private val nextIssueErrors =
    errors(Room.Refusal.values.toSeq ++ Room.NextIssueRefusal.values)

  private def command(segment: String) = endpoint.post
    .in(roomPath / segment)
    .in(sessionIn)
    .out(statusCode(StatusCode.NoContent))
    .errorOut(commandErrors)

  val vote = endpoint.post
    .in(roomPath / "vote")
    .in(sessionIn)
    .in(jsonBody[VoteRequest])
    .out(statusCode(StatusCode.NoContent))
    .errorOut(voteErrors)

  val nextIssue = endpoint.post
    .in(roomPath / "next-issue")
    .in(sessionIn)
    .in(jsonBody[NextIssueRequest])
    .out(statusCode(StatusCode.NoContent))
    .errorOut(nextIssueErrors)

  val show      = command("show")
  val clear     = command("clear")
  val revote    = command("revote")
  val editIssue = command("edit-issue").in(jsonBody[EditIssueRequest])
  val role      = command("role").in(jsonBody[RoleRequest])

  val leave = endpoint.post
    .in(roomPath / "leave")
    .in(query[Room.ConnectionId]("connectionId"))
    .in(sessionIn)
    .out(statusCode(StatusCode.NoContent))
    .errorOut(commandErrors)

  val all: List[AnyEndpoint] =
    List(
      createRoom,
      join,
      events,
      history,
      vote,
      show,
      clear,
      revote,
      editIssue,
      nextIssue,
      role,
      leave
    )
end Endpoints
