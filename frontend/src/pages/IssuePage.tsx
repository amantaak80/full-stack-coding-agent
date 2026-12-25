import { getIssue } from "../api/issues";
import { Fixes } from "../components/Fixes";
import { Replies } from "../components/Replies";
import { SupportButton } from "../components/SupportButton";
import { Failure, Loading, Person, StatusPill } from "../components/ui";
import { useApi, useSession, useTitle } from "../hooks";
import { CATEGORY_LABELS, formatDate } from "../labels";

export function IssuePage({ id }: { id: number }) {
  const { user } = useSession();
  const { data: issue, error, loading, reload } = useApi(
    `issue/${id}`,
    (signal) => getIssue(id, signal),
    user?.id, // "supported by me" changes with who is looking
  );
  useTitle(issue?.title ?? "Issue");

  return (
    <>
      <a className="back" href="#/">
        ← All issues
      </a>
      <div tabIndex={-1} data-region>
        {loading && <Loading label="Loading the issue…" />}
        {error && (
          <Failure
            message={error.status === 404 ? "This issue does not exist." : error.message}
            onRetry={error.status === 404 ? undefined : reload}
          />
        )}
        {issue && (
          <>
            <article className="card detail">
              {issue.photo_url && <img className="hero-photo" src={issue.photo_url} alt={`Photo of: ${issue.title}`} />}
              <div className="detail-body">
                <div className="tags">
                  <StatusPill status={issue.status} />
                  <span className="tag">{CATEGORY_LABELS[issue.category]}</span>
                </div>
                <h1>{issue.title}</h1>
                <p className="location">{issue.location}</p>
                <p className="meta">
                  Posted by <Person user={issue.owner} />
                  <span>{formatDate(issue.created_at)}</span>
                </p>
                <p className="text">{issue.description}</p>
                <SupportButton issue={issue} />
              </div>
            </article>
            {issue.status === "waiting" && (
              <p className="banner">Someone reported this fixed. The person who posted it has to confirm.</p>
            )}
            <Fixes issue={issue} onChanged={reload} />
            <Replies issueId={issue.id} />
          </>
        )}
      </div>
    </>
  );
}
