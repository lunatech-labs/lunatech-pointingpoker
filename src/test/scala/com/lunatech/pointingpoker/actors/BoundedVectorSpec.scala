package com.lunatech.pointingpoker.actors

import org.scalatest.matchers.must
import org.scalatest.wordspec.AnyWordSpec

class BoundedVectorSpec extends AnyWordSpec with must.Matchers:

  "BoundedVector" should {
    "keep every item, in order, below its limit" in {
      BoundedVector.empty[Int](3).appendedAll(List(1, 2)).toList mustBe List(1, 2)
    }

    "keep the newest items, oldest first, past its limit" in {
      val bounded = BoundedVector.empty[Int](3).appendedAll(List(1, 2)).appendedAll(List(3, 4, 5))
      bounded.toList mustBe List(3, 4, 5)
    }

    "be full at its limit only" in {
      val two = BoundedVector.empty[Int](3).appendedAll(List(1, 2))
      two.isFull mustBe false
      two.appendedAll(List(3)).isFull mustBe true
      two.appendedAll(List(3, 4)).isFull mustBe true
    }
  }
end BoundedVectorSpec
