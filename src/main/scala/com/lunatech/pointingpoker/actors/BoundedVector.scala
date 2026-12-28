package com.lunatech.pointingpoker.actors

// The newest `limit` items, oldest first: appending past the limit drops the oldest.
final case class BoundedVector[A] private (limit: Int, items: Vector[A]):
  def appendedAll(more: IterableOnce[A]): BoundedVector[A] =
    BoundedVector(limit, (items ++ more).takeRight(limit))
  def isFull: Boolean    = items.size == limit
  def toList: List[A]    = items.toList

object BoundedVector:
  def empty[A](limit: Int): BoundedVector[A] = BoundedVector(limit, Vector.empty)
