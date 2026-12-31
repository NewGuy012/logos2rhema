import Foundation

struct LRUCache<Key: Hashable, Value> {
	private let capacity: Int
	private var storage: [Key: Value] = [:]
	private var order: [Key] = []

	init(capacity: Int) {
		self.capacity = max(1, capacity)
	}

	var count: Int { storage.count }

	mutating func get(_ key: Key) -> Value? {
		guard let value = storage[key] else { return nil }
		touch(key)
		return value
	}

	mutating func set(_ key: Key, value: Value) {
		storage[key] = value
		touch(key)
		while order.count > capacity {
			storage.removeValue(forKey: order.removeFirst())
		}
	}

	mutating func removeAll() {
		storage.removeAll()
		order.removeAll()
	}

	private mutating func touch(_ key: Key) {
		order.removeAll { $0 == key }
		order.append(key)
	}
}
