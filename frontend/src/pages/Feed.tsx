import { useEffect, useState } from "react";
import { listIssues } from "../api/issues";
import { categorySchema, statusSchema } from "../api/schemas";
import { IssueCard } from "../components/IssueCard";
import { Empty, Failure, Loading } from "../components/ui";
import { usePaged, useSession, useTitle } from "../hooks";
import { CATEGORY_LABELS, STATUS_LABELS } from "../labels";
import { feedHref, navigate, type FeedParams } from "../router";

export function Feed({ filters }: { filters: FeedParams }) {
  useTitle("");
  const { user } = useSession();
  // The user is part of the key: "supported by me" changes with who is looking.
  const issues = usePaged(`${feedHref(filters)}|${user?.id ?? ""}`, (page, signal) => listIssues(filters, page, signal));
  const [search, setSearch] = useState(filters.q);
  const filtered = !!(filters.q || filters.status || filters.category);
  const change = (next: Partial<FeedParams>) => navigate(feedHref({ ...filters, ...next }), { replace: true });

  useEffect(() => setSearch(filters.q), [filters.q]);
  useEffect(() => {
    if (search === filters.q) return;
    const timer = setTimeout(() => change({ q: search }), 300);
    return () => clearTimeout(timer);
  });

  return (
    <>
      <div className="hero">
        <h1>Community issues</h1>
        <p>See what needs fixing nearby. Support what matters, and check that it really got done.</p>
      </div>

      <form className="filters" role="search" onSubmit={(event) => event.preventDefault()}>
        <label className="search">
          <span>Search</span>
          <input type="search" maxLength={100} placeholder="Title, description or place" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <label>
          <span>Status</span>
          <select value={filters.status} onChange={(e) => change({ status: statusSchema.safeParse(e.target.value).data ?? "" })}>
            <option value="">All</option>
            {statusSchema.options.map((value) => (
              <option key={value} value={value}>
                {STATUS_LABELS[value]}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Category</span>
          <select value={filters.category} onChange={(e) => change({ category: categorySchema.safeParse(e.target.value).data ?? "" })}>
            <option value="">All</option>
            {categorySchema.options.map((value) => (
              <option key={value} value={value}>
                {CATEGORY_LABELS[value]}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Sort by</span>
          <select value={filters.sort} onChange={(e) => change({ sort: e.target.value === "new" ? "new" : "top" })}>
            <option value="top">Popular</option>
            <option value="new">Newest</option>
          </select>
        </label>
      </form>

      {issues.loading && <Loading label="Loading issues…" />}
      {issues.error && <Failure message={issues.error.message} onRetry={issues.reload} />}
      {!issues.loading && !issues.error && (
        <>
          <p className="quiet" role="status">
            {issues.count} {issues.count === 1 ? "issue" : "issues"}
          </p>
          {issues.items.length === 0 &&
            (filtered ? (
              <Empty title="Nothing matches.">
                <a href="#/">Clear the search and filters</a>
              </Empty>
            ) : (
              <Empty title="No issues yet.">
                <a href="#/new">Be the first to post one</a>
              </Empty>
            ))}
          <div className="list">
            {issues.items.map((issue) => (
              <IssueCard key={issue.id} issue={issue} />
            ))}
          </div>
          {issues.more && (
            <button type="button" className="button secondary load-more" disabled={issues.loadingMore} onClick={() => void issues.loadMore()}>
              {issues.loadingMore ? "Loading…" : "Load more"}
            </button>
          )}
        </>
      )}
    </>
  );
}
