import type { Issue } from "../api/schemas";
import { CATEGORY_LABELS, formatDate } from "../labels";
import { SupportButton } from "./SupportButton";
import { Person, StatusPill } from "./ui";

export function IssueCard({ issue }: { issue: Issue }) {
  return (
    <article className="card issue-card">
      {issue.photo_url && <img className="thumb" src={issue.photo_url} alt="" loading="lazy" />}
      <div className="issue-main">
        <div className="tags">
          <StatusPill status={issue.status} />
          <span className="tag">{CATEGORY_LABELS[issue.category]}</span>
        </div>
        <h2>
          <a href={`#/issues/${issue.id}`}>{issue.title}</a>
        </h2>
        <p className="location">{issue.location}</p>
        <p className="meta">
          <Person user={issue.owner} />
          <span>{formatDate(issue.created_at)}</span>
          <a href={`#/issues/${issue.id}`}>
            {issue.reply_count} {issue.reply_count === 1 ? "reply" : "replies"}
          </a>
        </p>
      </div>
      <SupportButton issue={issue} />
    </article>
  );
}
