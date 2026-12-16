import type BetterSqlite3 from 'better-sqlite3'
import { randomUUID } from 'node:crypto'
import type { ChatMessage, ChatProvider, MemoryNote } from '@mypet/shared-types'

type DB = BetterSqlite3.Database

interface MessageRaw {
  id: string
  pet_id: string
  role: 'user' | 'pet'
  text: string
  provider: ChatProvider | null
  model: string | null
  created_at: string
}

const toMessage = (r: MessageRaw): ChatMessage => ({
  id: r.id,
  petId: r.pet_id,
  role: r.role,
  text: r.text,
  provider: r.provider,
  model: r.model,
  createdAt: r.created_at,
})

/** Saved companion chats, one conversation per pet. */
export class ChatRepository {
  constructor(private readonly db: DB) {}

  /** The newest `limit` messages for a pet, oldest first. */
  recent(petId: string, limit: number): ChatMessage[] {
    const rows = this.db
      .prepare('SELECT * FROM chat_messages WHERE pet_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?')
      .all(petId, limit) as MessageRaw[]
    return rows.reverse().map(toMessage)
  }

  add(m: Omit<ChatMessage, 'id'>): ChatMessage {
    const id = randomUUID()
    this.db
      .prepare('INSERT INTO chat_messages (id, pet_id, role, text, provider, model, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, m.petId, m.role, m.text, m.provider, m.model, m.createdAt)
    return { id, ...m }
  }

  clear(petId: string | null): number {
    return petId === null
      ? this.db.prepare('DELETE FROM chat_messages').run().changes
      : this.db.prepare('DELETE FROM chat_messages WHERE pet_id = ?').run(petId).changes
  }
}

/** Short notes the user chose to tell their pets ("I'm learning Spanish"). */
export class MemoryRepository {
  constructor(private readonly db: DB) {}

  list(): MemoryNote[] {
    return (this.db.prepare('SELECT * FROM chat_memory ORDER BY created_at, rowid').all() as { id: string; text: string; created_at: string }[]).map(
      (r) => ({ id: r.id, text: r.text, createdAt: r.created_at }),
    )
  }

  count(): number {
    return (this.db.prepare('SELECT count(*) AS n FROM chat_memory').get() as { n: number }).n
  }

  add(text: string): MemoryNote {
    const note = { id: randomUUID(), text, createdAt: new Date().toISOString() }
    this.db.prepare('INSERT INTO chat_memory (id, text, created_at) VALUES (?, ?, ?)').run(note.id, note.text, note.createdAt)
    return note
  }

  delete(id: string): boolean {
    return this.db.prepare('DELETE FROM chat_memory WHERE id = ?').run(id).changes > 0
  }

  clear(): number {
    return this.db.prepare('DELETE FROM chat_memory').run().changes
  }
}
