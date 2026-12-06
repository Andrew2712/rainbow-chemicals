import { z } from "zod";
import { pool } from "./db.mjs";
import { scope } from "./access.mjs";
const filters = z.object({
  q: z.string().max(200).default(""),
  department: z.enum(["Export", "Import", ""]).default(""),
  status: z
    .enum(["Pending", "In Progress", "Blocked", "Delayed", "Completed", ""])
    .default(""),
  workflow: z.string().max(32).default(""),
  priority: z.enum(["Low", "Medium", "High", ""]).default(""),
  from: z.union([z.iso.date(), z.literal("")]).default(""),
  to: z.union([z.iso.date(), z.literal("")]).default(""),
  sort: z.enum(["Newest", "Oldest", "ETA"]).default("Newest"),
  page: z.coerce.number().int().min(1).max(100000).default(1),
});
export async function list(user, query) {
  const f = filters.parse(Object.fromEntries(query));
  const values = [
    scope(user),
    f.department,
    f.workflow,
    f.priority,
    f.from || null,
    f.to || null,
    f.q,
    f.status,
  ];
  const base = `with scoped as (
 select id,number,department,workflow,created,data,
 case when flags.all_done then 'Completed' when flags.blocked then 'Blocked' when data->>'eta'<>'' and data->>'eta'<to_char(now() at time zone 'UTC','YYYY-MM-DD') then 'Delayed' when flags.started then 'In Progress' else 'Pending' end as status,
 coalesce(round(100.0*flags.done/nullif(flags.applicable,0)),0)::int as progress
 from tickets cross join lateral (
 select bool_and(k->>'status' in ('Completed','Not Applicable') or (k->>'mandatory')::boolean=false) as all_done,
 bool_or(k->>'status'='Blocked') as blocked,bool_or(k->>'status' in ('Blocked','In Progress','Completed')) as started,
 count(*) filter(where k->>'status'='Completed') as done,count(*) filter(where k->>'status'<>'Not Applicable') as applicable from jsonb_array_elements(data->'tasks') k) flags
 where ($1::text is null or department=$1) and ($2='' or department=$2) and ($3='' or workflow=$3) and ($4='' or data->>'priority'=$4)
 and ($5::date is null or created>=($5::date::timestamp at time zone 'UTC')) and ($6::date is null or created<(($6::date+1)::timestamp at time zone 'UTC'))
 and ($7='' or strpos(lower(concat_ws(' ',number,data->>'party',data->>'order',data->>'reference')),lower($7))>0))
 select id,number,department,workflow,created,data-'tasks'-'costs' as data,status,progress,count(*) over()::int as total from scoped where ($8='' or status=$8)`;
  const sort = {
    Newest: "created desc,id",
    Oldest: "created,id",
    ETA: "nullif(data->>'eta','') nulls last,id",
  }[f.sort];
  const result = await pool.query(
    base + " order by " + sort + " limit 20 offset $9",
    [...values, (f.page - 1) * 20],
  );
  return { tickets: result.rows, total: result.rows[0]?.total || 0 };
}
