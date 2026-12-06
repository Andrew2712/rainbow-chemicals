import { Button, Empty, Icon, Select, showDate } from "./ui";
import "./checklist.css";

export function Checklist({
  ticket,
  people,
  statuses,
  editable,
  busy,
  onAdd,
  onOpenTask,
  onAssign,
  onStatus,
  onFiles,
}) {
  const { tasks } = ticket.data;
  const excluded = tasks.filter(
    ({ status }) => status === "Not Applicable",
  ).length;
  const applicable = tasks.length - excluded;
  const pending = applicable - ticket.done;
  const names = new Map(people);
  const fileCounts = new Map();
  for (const { task } of ticket.files)
    fileCounts.set(task, (fileCounts.get(task) || 0) + 1);

  return (
    <section className="panel checklist" aria-labelledby="checklist-title">
      <div className="checklist-heading">
        <div className="checklist-line">
          <h2 id="checklist-title">Checklist</h2>
          <span className="checklist-count">
            {ticket.done}/{applicable} completed
          </span>
        </div>
        <div className="checklist-line checklist-summary">
          <span>
            {tasks.length} {tasks.length === 1 ? "activity" : "activities"} ·{" "}
            {pending} pending
            {excluded > 0 && <> · {excluded} not applicable</>}
          </span>
          <span>{ticket.progress}% complete</span>
        </div>
        <div
          className="progress checklist-progress"
          role="progressbar"
          aria-label="Checklist progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={ticket.progress}
        >
          <i
            className={ticket.progress === 100 ? "done" : ""}
            style={{ width: ticket.progress + "%" }}
          />
        </div>
        <div className="checklist-line checklist-toolbar">
          <h3>Activity worksheet</h3>
          {editable && (
            <Button
              className="primary checklist-add"
              icon="plus"
              disabled={busy}
              onClick={onAdd}
            >
              Add item
            </Button>
          )}
        </div>
      </div>
      {tasks.length ? (
        <div
          className="scroll checklist-scroll"
          role="region"
          aria-label="Activity worksheet table"
          tabIndex={0}
        >
          <table className="checklist-table">
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Activity</th>
                <th scope="col">Assignee</th>
                <th scope="col">Due date</th>
                <th scope="col">Status</th>
                {editable && <th scope="col">Actions</th>}
                <th scope="col">Files</th>
              </tr>
            </thead>
            <tbody>
              {tasks.map((task, index) => {
                const count = fileCounts.get(task.id) || 0;
                const countLabel = count === 1 ? "1 file" : count + " files";
                const state = task.status.toLowerCase().replaceAll(" ", "-");
                return (
                  <tr key={task.id}>
                    <td>{index + 1}</td>
                    <td>
                      <Button
                        className="checklist-task"
                        onClick={() => onOpenTask(task)}
                      >
                        {task.name}
                      </Button>
                      {task.stage && (
                        <small
                          className={
                            task.regulatory
                              ? "checklist-stage regulatory"
                              : "checklist-stage"
                          }
                        >
                          {task.stage}
                        </small>
                      )}
                    </td>
                    <td>
                      {editable ? (
                        <span className="checklist-select checklist-assignee">
                          <Select
                            aria-label={"Assignee for " + task.name}
                            items={
                              names.has(task.assignee)
                                ? people
                                : [
                                    [task.assignee, "Unavailable assignee"],
                                    ...people,
                                  ]
                            }
                            value={task.assignee}
                            disabled={busy}
                            onChange={(event) =>
                              onAssign(task, event.target.value)
                            }
                          />
                          <Icon name="chevron" size={15} />
                        </span>
                      ) : (
                        names.get(task.assignee) || "Unavailable assignee"
                      )}
                    </td>
                    <td>{showDate(task.due)}</td>
                    <td>
                      {editable ? (
                        <span
                          className={`checklist-select checklist-status ${state}`}
                        >
                          <Select
                            aria-label={"Status for " + task.name}
                            items={statuses}
                            value={task.status}
                            disabled={busy}
                            onChange={(event) =>
                              onStatus(task, event.target.value)
                            }
                          />
                          <Icon name="chevron" size={15} />
                        </span>
                      ) : (
                        <span className={`checklist-status ${state}`}>
                          {task.status}
                        </span>
                      )}
                    </td>
                    {editable && (
                      <td>
                        <Button
                          className="checklist-upload"
                          icon="upload"
                          aria-label={"Upload files for " + task.name}
                          onClick={() => onFiles(task, true)}
                        >
                          Upload
                        </Button>
                      </td>
                    )}
                    <td>
                      {count ? (
                        <Button
                          className="checklist-files"
                          icon="clip"
                          aria-label={`View ${countLabel} for ${task.name}`}
                          onClick={() => onFiles(task, false)}
                        >
                          {countLabel}
                        </Button>
                      ) : (
                        <span className="checklist-files" aria-label="No files">
                          <Icon name="clip" size={16} /> —
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>No checklist activities yet.</Empty>
      )}
    </section>
  );
}
