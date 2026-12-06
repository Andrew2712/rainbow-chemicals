import { z } from "zod";
import { hash } from "@node-rs/argon2";
import { randomUUID } from "node:crypto";
import { transaction, pool, audit } from "./db.mjs";
import { scope, ticket, permit } from "./access.mjs";
import {
  states,
  roles,
  currencies,
  metrics,
  check,
  today,
  tasksFor,
  lineAmount,
} from "./domain.mjs";
import { documentAction } from "./publication.mjs";
export const short = z.string().trim().min(1).max(200);
const id = z.uuid(),
  date = z.union([z.iso.date(), z.literal("")]);
const priority = z.enum(["Low", "Medium", "High"]);
const shipment = z
  .object({
    workflow: short,
    party: short,
    order: short,
    reference: z.string().max(150),
    priority,
    eta: date,
    assignee: id,
    answers: z
      .object({
        payment: z.enum(["Advance", "LC"]),
        fob: z.boolean(),
        dm: z.boolean(),
        direct: z.boolean(),
        stock: z.boolean(),
      })
      .strict(),
    details: z.string().max(3000),
  })
  .strict();
const taskEdit = z
  .object({
    id,
    status: z.enum(states),
    reason: z.string().trim().max(1000),
    assignee: id,
    due: date,
    remarks: z.string().max(2000),
  })
  .strict();
const cost = z
  .object({
    charge: id,
    currency: z.enum(currencies),
    base: z.string(),
    rate: z.string(),
    amount: z.string(),
  })
  .strict();
const notify = (db, uid, tid, msg) =>
  db.query(
    "insert into notifications(user_id,ticket,message) values($1,$2,$3)",
    [uid, tid, msg],
  );
async function assignee(db, id, dept) {
  check(
    (
      await db.query(
        "select 1 from users where id=$1 and active and role in ($2,'Admin')",
        [id, dept],
      )
    ).rowCount,
    "Choose an active department assignee.",
  );
}
export async function workspace(user) {
  const dep = scope(user);
  const [tickets, templates, charges, users, alerts, activity] =
    await Promise.all([
      pool.query(
        "select id,number,department,workflow,created,revision,data from tickets where ($1::text is null or department=$1) order by created desc",
        [dep],
      ),
      pool.query(
        "select distinct on(t.key) t.definition-'steps' as info,jsonb_array_length(t.definition->'steps') as count,coalesce(s.active,true) as active from templates t left join workflow_settings s on s.key=t.key where ($1::text is null or t.definition->>'department'=$1) order by t.key,t.version desc",
        [dep],
      ),
      pool.query("select * from charges order by name"),
      pool.query(
        "select id,name,role,active,case when $2 then email end as email from users where ($1::text is null or role in ($1,'Admin')) and (active or $2) order by name",
        [dep, user.role === "Admin"],
      ),
      pool.query(
        "select n.id,n.ticket,n.message,n.seen from notifications n join tickets t on t.id=n.ticket where user_id=$1 and ($2::text is null or t.department=$2) order by n.id desc limit 100",
        [user.id, dep],
      ),
      pool.query(
        "select a.id,a.ticket,a.action,a.created,t.number,u.name from activity a join tickets t on t.id=a.ticket left join users u on u.id=a.actor where ($1::text is null or t.department=$1) order by a.id desc limit 12",
        [dep],
      ),
    ]);
  return {
    user,
    tickets: tickets.rows.map((t) => ({
      ...t,
      ...metrics(t.data.tasks, t.data.eta),
    })),
    templates: templates.rows.map((t) => ({
      ...t.info,
      count: t.count,
      active: t.active,
    })),
    charges: charges.rows,
    users: users.rows,
    alerts: alerts.rows,
    activity: activity.rows,
  };
}
export async function detail(user, id) {
  const t = await ticket(pool, user, id);
  const [files, docs, history] = await Promise.all([
    pool.query("select * from files where ticket=$1 order by name", [id]),
    pool.query(
      "select d.*,v.content from documents d join versions v on v.document=d.id and v.version=d.version where d.ticket=$1 order by d.kind",
      [id],
    ),
    pool.query(
      "select a.id,a.action,a.detail,a.created,u.name from activity a left join users u on u.id=a.actor where ticket=$1 order by a.id desc",
      [id],
    ),
  ]);
  return {
    ...t,
    ...metrics(t.data.tasks, t.data.eta),
    files: files.rows,
    documents: docs.rows,
    history: history.rows,
  };
}
export async function act(user, action, payload, tid, revision) {
  return transaction(async (db) => {
    if (action === "readAlerts") {
      await db.query("update notifications set seen=true where user_id=$1", [
        user.id,
      ]);
      return;
    }
    if (["user", "charge"].includes(action)) {
      await permit(user, "admin");
      if (action === "charge") {
        const p = z
          .object({
            id: id.optional(),
            name: short,
            percent: z.boolean(),
            category: z.enum(["Invoice", "Charge"]),
            active: z.boolean(),
          })
          .strict()
          .parse(payload);
        if (p.id)
          await db.query(
            "update charges set name=$2,percent=$3,category=$4,active=$5 where id=$1",
            [p.id, p.name, p.percent, p.category, p.active],
          );
        else
          await db.query(
            "insert into charges(name,percent,category,active) values($1,$2,$3,$4)",
            [p.name, p.percent, p.category, p.active],
          );
      } else {
        const p = z
          .object({
            id: id.optional(),
            name: short,
            email: z.email().max(254),
            role: z.enum(roles),
            password: z.string().max(128),
            active: z.boolean(),
          })
          .strict()
          .parse(payload);
        check(
          !p.id || p.id !== user.id || (p.active && p.role === "Admin"),
          "Keep your administrator account active.",
        );
        check(
          (p.id && !p.password) || p.password.length >= 12,
          "Use at least 12 characters for the password.",
        );
        const password = p.password ? await hash(p.password) : null;
        if (p.id) {
          await db.query(
            "update users set name=$2,email=$3,role=$4,password=coalesce($5,password),active=$6 where id=$1",
            [p.id, p.name, p.email.toLowerCase(), p.role, password, p.active],
          );
          await db.query("delete from sessions where user_id=$1", [p.id]);
        } else
          await db.query(
            "insert into users(name,email,role,password,active) values($1,$2,$3,$4,$5)",
            [p.name, p.email.toLowerCase(), p.role, password, p.active],
          );
      }
      await audit(
        db,
        user.id,
        null,
        action === "user" ? "User settings saved" : "Charge type saved",
        { name: payload.name },
      );
      return;
    }
    if (action === "create") {
      const p = shipment.parse(payload);
      const template = (
        await db.query(
          "select t.* from templates t left join workflow_settings s on s.key=t.key where t.key=$1 and coalesce(s.active,true) order by t.version desc limit 1",
          [p.workflow],
        )
      ).rows[0];
      check(template, "Unknown workflow.");
      const d = template.definition;
      await permit(user, "write", d.department);
      await assignee(db, p.assignee, d.department);
      const year = Number(today().slice(0, 4));
      const counter = (
        await db.query(
          "insert into counters values($1,$2,1) on conflict(department,year) do update set value=counters.value+1 returning value",
          [d.department, year],
        )
      ).rows[0].value;
      const number =
        d.department.slice(0, 3).toUpperCase() +
        "-" +
        year +
        "-" +
        String(counter).padStart(4, "0");
      const teams = [
        ...new Set(d.steps.map((step) => step.defaultTeam).filter(Boolean)),
      ];
      const owners = teams.length
        ? (
            await db.query(
              "select distinct on(role) role,id from users where active and role=any($1) order by role,(id=$2) desc,name,id",
              [teams, p.assignee],
            )
          ).rows
        : [];
      const data = {
        ...p,
        tasks: tasksFor(
          d,
          p.answers,
          p.assignee,
          today(),
          Object.fromEntries(owners.map(({ role, id }) => [role, id])),
        ),
        costs: [],
      };
      const t = (
        await db.query(
          "insert into tickets(number,department,workflow,version,data) values($1,$2,$3,$4,$5) returning id",
          [number, d.department, d.key, template.version, data],
        )
      ).rows[0];
      await audit(db, user.id, t.id, "Shipment created", { number });
      await notify(db, p.assignee, t.id, "Assigned shipment " + number);
      return t;
    }
    const t = await ticket(db, user, id.parse(tid), true);
    if (action.startsWith("doc."))
      return documentAction(db, user, t, action.slice(4), payload);
    await permit(user, "write", t.department);
    check(
      revision === t.revision,
      "This shipment changed. Refresh and try again.",
      409,
    );
    const data = t.data;
    let event,
      change = {};
    switch (action) {
      case "header": {
        const p = z.object({ priority, eta: date }).strict().parse(payload);
        change = {
          before: { priority: data.priority, eta: data.eta },
          after: p,
        };
        Object.assign(data, p);
        event = "Shipment details updated";
        break;
      }
      case "task": {
        const p = taskEdit.parse(payload);
        const task = data.tasks.find((x) => x.id === p.id);
        check(task, "Unknown activity.");
        check(
          !["Blocked", "Not Applicable"].includes(p.status) || p.reason,
          "Enter a reason for this status.",
        );
        await assignee(db, p.assignee, t.department);
        change = {
          activity: task.name,
          before: {
            status: task.status,
            assignee: task.assignee,
            due: task.due,
          },
          after: p,
        };
        if (
          task.assignee !== p.assignee ||
          (p.status === "Blocked" && task.status !== "Blocked")
        )
          await notify(
            db,
            p.assignee,
            t.id,
            t.number + " · " + task.name + " · " + p.status,
          );
        Object.assign(task, p, {
          completed:
            p.status === "Completed" ? task.completed || today() : null,
        });
        event = "Activity updated";
        break;
      }
      case "manual": {
        const p = z
          .object({ name: short, assignee: id, due: date })
          .strict()
          .parse(payload);
        await assignee(db, p.assignee, t.department);
        data.tasks.push({
          ...p,
          id: randomUUID(),
          position: (data.tasks.at(-1)?.position || 0) + 1,
          manual: true,
          creator: user.id,
          mandatory: true,
          stage: "Added manually",
          status: "Not Started",
          reason: "",
        });
        event = "Checklist item added";
        change = p;
        await notify(db, p.assignee, t.id, "New activity · " + p.name);
        break;
      }
      case "removeTask": {
        const item = data.tasks.find((x) => x.id === payload.id);
        check(
          item?.manual &&
            item.status === "Not Started" &&
            (item.creator === user.id || user.role === "Admin"),
          "Only the creator or an administrator can remove an unstarted manual item.",
          403,
        );
        check(
          !(await db.query("select 1 from files where task=$1", [item.id]))
            .rowCount,
          "This item has attached files.",
        );
        data.tasks = data.tasks.filter((x) => x.id !== item.id);
        change = { name: item.name };
        event = "Checklist item removed";
        break;
      }
      case "cost": {
        const p = cost.parse(payload);
        const c = (
          await db.query("select * from charges where id=$1 and active", [
            p.charge,
          ])
        ).rows[0];
        check(c, "Choose an active charge type.");
        change = {
          ...p,
          id: randomUUID(),
          name: c.name,
          category: c.category,
          amount: lineAmount(c.percent, p.base, p.rate, p.amount),
        };
        data.costs.push(change);
        event = "Cost recorded";
        break;
      }
      case "removeCost": {
        const line = data.costs.find((x) => x.id === payload.id);
        check(line, "Unknown cost line.");
        data.costs = data.costs.filter((x) => x.id !== line.id);
        change = line;
        event = "Cost removed";
        break;
      }
      case "comment": {
        change = z
          .object({
            text: z.string().trim().min(1).max(2000),
            task: id.optional(),
          })
          .strict()
          .parse(payload);
        check(
          !change.task || data.tasks.some((x) => x.id === change.task),
          "Unknown activity.",
        );
        event = "Comment added";
        break;
      }
      default:
        check(false, "Unknown operation.");
    }
    await db.query(
      "update tickets set data=$1,revision=revision+1 where id=$2",
      [data, t.id],
    );
    await audit(db, user.id, t.id, event, change);
  });
}
