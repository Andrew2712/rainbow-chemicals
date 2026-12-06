import "dotenv/config";
import { pool, transaction } from "../lib/db.mjs";
import { today } from "../lib/domain.mjs";
export async function reminders(db, date = today()) {
  const result = await db.query(
    `insert into notifications(user_id,ticket,message,event_key)
 select (k->>'assignee')::uuid,t.id,t.number||' · Overdue: '||(k->>'name'),concat('due-',t.id,'-',k->>'id','-',k->>'due','-',k->>'assignee')
 from tickets t cross join lateral jsonb_array_elements(t.data->'tasks') k join users u on u.id=(k->>'assignee')::uuid and u.active
 where k->>'status' not in ('Completed','Not Applicable') and k->>'due'<>'' and k->>'due'<$1 on conflict(event_key) do nothing`,
    [date],
  );
  await db.query(
    "delete from sessions where seen<now()-interval '8 hours' or created<now()-interval '24 hours'",
  );
  await db.query("delete from rate_windows where expires<now()");
  return result.rowCount;
}
if (process.argv[1]?.replaceAll("\\", "/").endsWith("/reminders.mjs")) {
  try {
    console.log(
      "Overdue notifications created:",
      await transaction((db) => reminders(db)),
    );
  } finally {
    await pool.end();
  }
}
