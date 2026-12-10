export function withTransaction(db, work) {
  return db.client.withSession((session) => session.withTransaction(() => work(session)));
}
