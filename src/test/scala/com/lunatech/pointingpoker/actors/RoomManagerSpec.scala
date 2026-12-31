package com.lunatech.pointingpoker.actors

import java.util.UUID

import scala.concurrent.ExecutionContext
import scala.concurrent.duration.DurationInt

import org.apache.pekko.actor.testkit.typed.Effect
import org.apache.pekko.actor.testkit.typed.scaladsl.{ActorTestKit, BehaviorTestKit, TestInbox}
import org.apache.pekko.testkit.*
import com.lunatech.pointingpoker.actors.RoomDataFixtures.*
import com.lunatech.pointingpoker.actors.RoomManager.RoomManagerData
import com.lunatech.pointingpoker.slug.{Slug, Vocabulary}
import com.lunatech.pointingpoker.slug.SlugFixtures.{ScriptedRandom, StuckRandom, aSlug}
import org.scalatest.BeforeAndAfterAll
import org.scalatest.matchers.must
import org.scalatest.wordspec.AnyWordSpec

class RoomManagerSpec extends AnyWordSpec with must.Matchers with BeforeAndAfterAll:

  val testKit: ActorTestKit = ActorTestKit()

  val user1Name = "user 1"
  val user2Name = "user 2"

  override def afterAll(): Unit =
    testKit.shutdownTestKit()

  "RoomManager Actor" should {
    "create room" in {
      val managerRef = testKit.spawn(RoomManager(testGracePeriod, testStopAfterIdle))
      val sender     = testKit.createTestProbe[RoomManager.Response]()

      managerRef ! RoomManager.CreateRoom(sender.ref)

      sender.expectMessageType[RoomManager.RoomId]
    }

    "create a room under a valid slug, spawned under that name" in {
      val behaviorTestKit = BehaviorTestKit(RoomManager(testGracePeriod, testStopAfterIdle))
      val inbox           = TestInbox[RoomManager.Response]()

      behaviorTestKit.run(RoomManager.CreateRoom(inbox.ref))

      val slug = inbox.receiveMessage() match
        case RoomManager.RoomId(value)  => value
        case RoomManager.NoFreeRoomName => fail("expected a room")
      Slug.parse(slug.raw) mustBe Some(slug)
      behaviorTestKit.retrieveAllEffects().collect { case s: Effect.Spawned[?] =>
        s.childName
      } mustBe
        Seq(slug.raw)
    }

    "create a room under a slug no live room holds" in {
      def nth(i: Int) = Slug
        .parse(s"${Vocabulary.character(i)}-${Vocabulary.appearance(i)}-${Vocabulary.animal(i)}")
        .get
      val live            = testKit.createTestProbe[Room.Command]()
      val behaviorTestKit = BehaviorTestKit(
        RoomManager.receiveBehaviour(
          RoomManagerData(Map(nth(0) -> live.ref)),
          testGracePeriod,
          testStopAfterIdle,
          ScriptedRandom(0, 0, 0, 1, 1, 1)
        )
      )
      val inbox = TestInbox[RoomManager.Response]()

      behaviorTestKit.run(RoomManager.CreateRoom(inbox.ref))

      inbox.receiveMessage() mustBe RoomManager.RoomId(nth(1))
    }

    "refuse a room when every draw hits a live one, and keep serving" in {
      val behaviorTestKit =
        BehaviorTestKit(
          RoomManager.receiveBehaviour(
            RoomManagerData.empty,
            testGracePeriod,
            testStopAfterIdle,
            StuckRandom
          )
        )
      val inbox = TestInbox[RoomManager.Response]()

      behaviorTestKit.run(RoomManager.CreateRoom(inbox.ref))
      val first = inbox.receiveMessage()
      behaviorTestKit.run(RoomManager.CreateRoom(inbox.ref))

      inbox.receiveMessage() mustBe RoomManager.NoFreeRoomName
      behaviorTestKit.logEntries().map(e => (e.level, e.message)) mustBe
        Seq((org.slf4j.event.Level.ERROR, "No free room name found with 1 rooms live"))
      behaviorTestKit.run(RoomManager.CreateRoom(inbox.ref))
      inbox.receiveMessage() mustBe RoomManager.NoFreeRoomName
      first mustBe a[RoomManager.RoomId]
    }

    "connect user to room" in {
      val roomId     = aSlug()
      val roomProbe  = testKit.createTestProbe[Room.Command]()
      val managerRef =
        testKit.spawn(
          RoomManager.receiveBehaviour(
            RoomManagerData(Map(roomId -> roomProbe.ref)),
            testGracePeriod,
            testStopAfterIdle
          )
        )
      val user1Probe    = TestProbe()(using testKit.system.classicSystem)
      val user2Probe    = TestProbe()(using testKit.system.classicSystem)
      val token1        = Room.SessionToken.mint()
      val token2        = Room.SessionToken.mint()
      val userId1       = UUID.randomUUID()
      val userId2       = UUID.randomUUID()
      val connectionId1 = newConnectionId()
      val connectionId2 = newConnectionId()

      managerRef ! RoomManager.ConnectToRoom(
        roomId,
        userId1,
        user1Name,
        token1,
        connectionId1,
        user1Probe.ref
      )
      managerRef ! RoomManager.ConnectToRoom(
        roomId,
        userId2,
        user2Name,
        token2,
        connectionId2,
        user2Probe.ref
      )

      roomProbe.expectMessage(Room.Join(userId1, user1Name, token1, connectionId1, user1Probe.ref))
      roomProbe.expectMessage(Room.Join(userId2, user2Name, token2, connectionId2, user2Probe.ref))
    }

    "no-op ConnectToRoom for an unknown room" in {
      val behaviorTestKit = BehaviorTestKit(RoomManager(testGracePeriod, testStopAfterIdle))
      val unknownRoomId   = aSlug()
      val probe           = TestProbe()(using testKit.system.classicSystem)

      // No startup effects to drain: setup no longer spawns a MessageAdapter on this branch.
      behaviorTestKit.retrieveAllEffects()

      behaviorTestKit.run(
        RoomManager.ConnectToRoom(
          unknownRoomId,
          UUID.randomUUID(),
          "Alice",
          Room.SessionToken.mint(),
          newConnectionId(),
          probe.ref
        )
      )

      behaviorTestKit.retrieveAllEffects() mustBe empty
    }

    "pass RequestSession through to the room, auto-creating it if needed" in {
      val behaviorTestKit = BehaviorTestKit(RoomManager(testGracePeriod, testStopAfterIdle))
      val roomId          = aSlug()
      val sessionProbe    = testKit.createTestProbe[Room.SessionMinted]()

      // Facilitator, not the Voter every other call sends, so a hard-coded role would fail here.
      behaviorTestKit.run(
        RoomManager.RequestSession(roomId, "Alice", Room.Role.Facilitator, None, sessionProbe.ref)
      )

      val childInbox = behaviorTestKit.childInbox[Room.Command](roomId.raw)
      childInbox.expectMessage(
        Room.RequestSession("Alice", Room.Role.Facilitator, None, sessionProbe.ref)
      )
    }

    "pass ValidateToken through to an existing room" in {
      val roomId     = aSlug()
      val roomProbe  = testKit.createTestProbe[Room.Command]()
      val managerRef =
        testKit.spawn(
          RoomManager.receiveBehaviour(
            RoomManagerData(Map(roomId -> roomProbe.ref)),
            testGracePeriod,
            testStopAfterIdle
          )
        )
      val resultProbe = testKit.createTestProbe[Room.TokenResolution]()
      val token       = Room.SessionToken.mint()

      managerRef ! RoomManager.ValidateToken(roomId, token, resultProbe.ref)

      roomProbe.expectMessage(Room.ValidateToken(token, resultProbe.ref))
    }

    "pass PullHistory through to an existing room" in {
      val roomId     = aSlug()
      val roomProbe  = testKit.createTestProbe[Room.Command]()
      val managerRef =
        testKit.spawn(
          RoomManager.receiveBehaviour(
            RoomManagerData(Map(roomId -> roomProbe.ref)),
            testGracePeriod,
            testStopAfterIdle
          )
        )
      val pullProbe = testKit.createTestProbe[Room.HistoryPull]()
      val token     = Room.SessionToken.mint()

      managerRef ! RoomManager.PullHistory(roomId, token, pullProbe.ref)

      roomProbe.expectMessage(Room.PullHistory(token, pullProbe.ref))
    }

    "pass RequestSession through to an existing room without creating a new one" in {
      val roomId     = aSlug()
      val roomProbe  = testKit.createTestProbe[Room.Command]()
      val managerRef =
        testKit.spawn(
          RoomManager.receiveBehaviour(
            RoomManagerData(Map(roomId -> roomProbe.ref)),
            testGracePeriod,
            testStopAfterIdle
          )
        )
      val sessionProbe = testKit.createTestProbe[Room.SessionMinted]()

      managerRef ! RoomManager.RequestSession(
        roomId,
        "Alice",
        Room.Role.Facilitator,
        None,
        sessionProbe.ref
      )

      roomProbe.expectMessage(
        Room.RequestSession("Alice", Room.Role.Facilitator, None, sessionProbe.ref)
      )
    }

    "resolve ValidateToken against an unknown room as Unresolved instead of creating it" in {
      val behaviorTestKit = BehaviorTestKit(RoomManager(testGracePeriod, testStopAfterIdle))
      val roomId          = aSlug()
      val resultProbe     = testKit.createTestProbe[Room.TokenResolution]()

      // No startup effects to drain: setup no longer spawns a MessageAdapter on this branch.
      behaviorTestKit.retrieveAllEffects()

      behaviorTestKit.run(
        RoomManager.ValidateToken(roomId, Room.SessionToken.mint(), resultProbe.ref)
      )

      resultProbe.expectMessage(Room.Unresolved)
      behaviorTestKit.retrieveAllEffects() mustBe empty
    }

    "answer PullHistory against an unknown room as Unresolved instead of creating it" in {
      val behaviorTestKit = BehaviorTestKit(RoomManager(testGracePeriod, testStopAfterIdle))
      val pullProbe       = testKit.createTestProbe[Room.HistoryPull]()

      behaviorTestKit.retrieveAllEffects()

      behaviorTestKit.run(
        RoomManager.PullHistory(aSlug(), Room.SessionToken.mint(), pullProbe.ref)
      )

      pullProbe.expectMessage(Room.Unresolved)
      behaviorTestKit.retrieveAllEffects() mustBe empty
    }

    "connect a user via SSE.source and register it with ConnectToRoom" in {
      import com.lunatech.pointingpoker.sse.SSE
      given ExecutionContext                     = testKit.system.executionContext
      given org.apache.pekko.stream.Materializer =
        org.apache.pekko.stream.Materializer.matFromSystem(using testKit.system.classicSystem)

      val roomId       = aSlug()
      val userId       = UUID.randomUUID()
      val token        = Room.SessionToken.mint()
      val connectionId = newConnectionId()
      val classicProbe = org.apache.pekko.testkit.TestProbe()(using testKit.system.classicSystem)

      // ConnectToRoom is sent to a classic ActorRef in production (roomManager.toClassic),
      // so drive SSE.source with a classic probe standing in for it.
      SSE
        .source(classicProbe.ref, roomId, userId, "user 1", token, connectionId)
        .to(org.apache.pekko.stream.scaladsl.Sink.ignore)
        .run()

      classicProbe.expectMsgPF() { case RoomManager.ConnectToRoom(rId, uId, name, tok, cId, _) =>
        rId mustBe roomId
        uId mustBe userId
        name mustBe "user 1"
        tok mustBe token
        cId mustBe connectionId
      }
    }

    "report stream termination to the room manager as ConnectionCompleted" in {
      import com.lunatech.pointingpoker.sse.SSE
      given ExecutionContext                     = testKit.system.executionContext
      given org.apache.pekko.stream.Materializer =
        org.apache.pekko.stream.Materializer.matFromSystem(using testKit.system.classicSystem)

      val roomId       = aSlug()
      val userId       = UUID.randomUUID()
      val token        = Room.SessionToken.mint()
      val connectionId = newConnectionId()
      val classicProbe = org.apache.pekko.testkit.TestProbe()(using testKit.system.classicSystem)

      // Sink.cancelled cancels downstream demand immediately, terminating the source.
      SSE
        .source(classicProbe.ref, roomId, userId, "user 1", token, connectionId)
        .to(org.apache.pekko.stream.scaladsl.Sink.cancelled)
        .run()

      classicProbe.expectMsgPF() { case RoomManager.ConnectToRoom(_, uId, _, _, _, _) =>
        uId mustBe userId
      }
      classicProbe.expectMsgPF() { case RoomManager.ConnectionCompleted(rId, uId, _) =>
        rId mustBe roomId
        uId mustBe userId
      }
    }

    "handle connection completed" in {
      val roomId     = aSlug()
      val roomProbe  = testKit.createTestProbe[Room.Command]()
      val managerRef =
        testKit.spawn(
          RoomManager.receiveBehaviour(
            RoomManagerData(Map(roomId -> roomProbe.ref)),
            testGracePeriod,
            testStopAfterIdle
          )
        )
      val userId = UUID.randomUUID()
      val ref    = TestProbe()(using testKit.system.classicSystem).ref

      managerRef ! RoomManager.ConnectionCompleted(roomId, userId, ref)

      roomProbe.expectMessage(Room.Leave(userId, ref))
    }

    "handle connection failure by removing the user from the room" in {
      val roomId     = aSlug()
      val roomProbe  = testKit.createTestProbe[Room.Command]()
      val managerRef =
        testKit.spawn(
          RoomManager.receiveBehaviour(
            RoomManagerData(Map(roomId -> roomProbe.ref)),
            testGracePeriod,
            testStopAfterIdle
          )
        )
      val userId = UUID.randomUUID()
      val ref    = TestProbe()(using testKit.system.classicSystem).ref

      managerRef ! RoomManager.ConnectionFailure(roomId, userId, ref, new RuntimeException("boom"))

      roomProbe.expectMessage(Room.Leave(userId, ref))
    }

    "handle typed per-command messages" in {
      val roomId     = aSlug()
      val roomProbe  = testKit.createTestProbe[Room.Command]()
      val managerRef =
        testKit.spawn(
          RoomManager.receiveBehaviour(
            RoomManagerData(Map(roomId -> roomProbe.ref)),
            testGracePeriod,
            testStopAfterIdle
          )
        )
      val token          = Room.SessionToken.mint()
      val replyProbe     = testKit.createTestProbe[Room.VoteResult]()
      val nextReplyProbe = testKit.createTestProbe[Room.NextIssueResult]()

      val connectionId = newConnectionId()

      managerRef ! RoomManager.Vote(roomId, Some(token), "5", replyProbe.ref)
      managerRef ! RoomManager.Show(roomId, Some(token), replyProbe.ref)
      managerRef ! RoomManager.Clear(roomId, Some(token), replyProbe.ref)
      managerRef ! RoomManager.Revote(roomId, Some(token), replyProbe.ref)
      managerRef ! RoomManager.EditIssue(roomId, Some(token), "issue name", replyProbe.ref)
      managerRef ! RoomManager.NextIssue(
        roomId,
        Some(token),
        4,
        "issue name",
        Some(Room.Outcome.Estimate("8")),
        nextReplyProbe.ref
      )
      managerRef ! RoomManager.Depart(roomId, Some(token), connectionId, replyProbe.ref)
      managerRef ! RoomManager.SwitchRole(
        roomId,
        Some(token),
        Room.Role.Facilitator,
        replyProbe.ref
      )

      roomProbe.expectMessage(Room.Vote(token, "5", replyProbe.ref))
      roomProbe.expectMessage(Room.ShowVotes(token, replyProbe.ref))
      roomProbe.expectMessage(Room.ClearVotes(token, replyProbe.ref))
      roomProbe.expectMessage(Room.ReVote(token, replyProbe.ref))
      roomProbe.expectMessage(Room.EditIssue(token, "issue name", replyProbe.ref))
      roomProbe.expectMessage(
        Room.NextIssue(token, 4, "issue name", Some(Room.Outcome.Estimate("8")), nextReplyProbe.ref)
      )
      roomProbe.expectMessage(Room.Depart(token, connectionId, replyProbe.ref))
      roomProbe.expectMessage(Room.SwitchRole(token, Room.Role.Facilitator, replyProbe.ref))
    }

    "no-op typed per-command messages for an unknown room" in {
      val knownRoomId   = aSlug()
      val unknownRoomId = aSlug()
      val roomProbe     = testKit.createTestProbe[Room.Command]()
      val replyProbe    = testKit.createTestProbe[Room.VoteResult]()
      val managerRef    =
        testKit.spawn(
          RoomManager.receiveBehaviour(
            RoomManagerData(Map(knownRoomId -> roomProbe.ref)),
            testGracePeriod,
            testStopAfterIdle
          )
        )

      managerRef ! RoomManager.Vote(
        unknownRoomId,
        Some(Room.SessionToken.mint()),
        "5",
        replyProbe.ref
      )

      roomProbe.expectNoMessage()
      replyProbe.expectMessage(Room.NoSession)
    }

    "no-op a command with no session token, without asking the room" in {
      val roomId     = aSlug()
      val roomProbe  = testKit.createTestProbe[Room.Command]()
      val replyProbe = testKit.createTestProbe[Room.VoteResult]()
      val managerRef =
        testKit.spawn(
          RoomManager.receiveBehaviour(
            RoomManagerData(Map(roomId -> roomProbe.ref)),
            testGracePeriod,
            testStopAfterIdle
          )
        )

      managerRef ! RoomManager.Vote(roomId, None, "5", replyProbe.ref)

      roomProbe.expectNoMessage()
      replyProbe.expectMessage(Room.NoSession)
    }

    "answer NoSession itself for a command on a room it does not hold" in {
      val replyProbe = testKit.createTestProbe[Room.CommandResult]()
      val managerRef = testKit.spawn(RoomManager(testGracePeriod, testStopAfterIdle))

      managerRef ! RoomManager.Show(
        aSlug(),
        Some(Room.SessionToken.mint()),
        replyProbe.ref
      )

      replyProbe.expectMessage(Room.NoSession)
    }

    "answer NoSession itself for a command with no token" in {
      val replyProbe = testKit.createTestProbe[Room.CommandResult]()
      val managerRef = testKit.spawn(RoomManager(testGracePeriod, testStopAfterIdle))

      managerRef ! RoomManager.Show(aSlug(), None, replyProbe.ref)

      replyProbe.expectMessage(Room.NoSession)
    }

    "keep a member's vote when ConnectToRoom re-registers them after a reconnect" in {
      val roomId      = aSlug()
      val userId      = UUID.randomUUID()
      val token       = Room.SessionToken.mint()
      val firstProbe  = TestProbe()(using testKit.system.classicSystem)
      val secondProbe = TestProbe()(using testKit.system.classicSystem)
      val alice       = Attendee(userId, "Alice", false, "", firstProbe.ref, token)
      // Alice's session exists before her member does, which is the state ConnectToRoom
      // always arrives in; without it the room's Join guard drops the connection.
      val roomRef = testKit.spawn(
        Room(roomId, withUsers().withMemberlessSession(alice), testGracePeriod, testStopAfterIdle)
      )
      val dataProbe  = testKit.createTestProbe[Room.DataStatus]()
      val managerRef =
        testKit.spawn(
          RoomManager.receiveBehaviour(
            RoomManagerData(Map(roomId -> roomRef)),
            testGracePeriod,
            testStopAfterIdle
          )
        )

      managerRef ! RoomManager.ConnectToRoom(
        roomId,
        userId,
        "Alice",
        token,
        alice.connectionId,
        firstProbe.ref
      )
      // Waits for the room's own catch-up send, so the Join it forwards asynchronously via
      // managerRef is guaranteed applied before Vote is sent directly to roomRef below.
      firstProbe.expectMsgType[RoomSnapshot]
      roomRef ! Room.Vote(token, "5", testKit.createTestProbe[Room.VoteResult]().ref)
      managerRef ! RoomManager.ConnectToRoom(
        roomId,
        userId,
        "Alice",
        token,
        alice.connectionId,
        secondProbe.ref
      )
      // Same barrier as above, so GetData below cannot race the reconnect's Join.
      secondProbe.expectMsgType[RoomSnapshot]
      roomRef ! Room.GetData(dataProbe.ref)

      val data = dataProbe.expectMessageType[Room.DataStatus].data
      data.estimateFor(alice) mustBe Some(("5", true))
    }

    "drop a stopped room from its map so a later request creates a fresh one" in {
      val roomId       = aSlug()
      val idleTimeout  = 200.millis
      val sessionProbe = testKit.createTestProbe[Room.SessionMinted]()
      val managerRef   = testKit.spawn(
        RoomManager.receiveBehaviour(RoomManagerData.empty, testGracePeriod, idleTimeout)
      )

      managerRef ! RoomManager.RequestSession(
        roomId,
        "Alice",
        Room.Role.Voter,
        None,
        sessionProbe.ref
      )
      val first = sessionProbe.expectMessageType[Room.SessionMinted]

      // The room's idle tick stops it and Terminated drops it from the map; a surviving
      // original would still resolve the first token, so Unresolved is what discriminates.
      // The interval must exceed stopAfterIdle: a poll is forwarded to the room and re-arms
      // its timer, so a faster loop would keep the room busy and it would never go idle.
      sessionProbe.awaitAssert(
        {
          val tokenProbe = testKit.createTestProbe[Room.TokenResolution]()
          managerRef ! RoomManager.ValidateToken(roomId, first.token, tokenProbe.ref)
          tokenProbe.expectMessage(500.millis, Room.Unresolved)
        },
        10.seconds,
        idleTimeout * 2
      )

      managerRef ! RoomManager.RequestSession(
        roomId,
        "Alice",
        Room.Role.Voter,
        None,
        sessionProbe.ref
      )
      sessionProbe.expectMessageType[Room.SessionMinted]
    }
  }
end RoomManagerSpec
