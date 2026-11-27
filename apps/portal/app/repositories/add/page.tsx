import Link from "next/link"
import { redirect } from "next/navigation"
import { ArrowRight, Check, Plus } from "lucide-react"
import { progressState } from "@devportal/core"
import { Button } from "@devportal/ui/components/button"
import { HowToScan } from "@/components/how-to-scan"
import { PageHeader } from "@/components/page-header"
import { RefreshWhileWaiting } from "@/components/refresh-while-waiting"
import { RepoIntegrations } from "@/components/repo-integrations"
import { RepoMark, repoStyle } from "@/components/repo-identity"
import { ScanProgressCard } from "@/components/scan-progress"
import { listRepositories, store } from "@/lib/gateway"

export const metadata = { title: "Add repository" }

/**
 * Add one repository: wait for its scan (live progress), then show what it
 * needs — integrations already connected, ones to connect, new connectors to
 * build — and the views that fit it. `?since=` marks when the user opened the
 * page (only scans after it count); `?repo=` shows the result for one repository.
 */
export default async function AddRepositoryPage(props: PageProps<"/repositories/add">) {
  const query = await props.searchParams
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)
  const repoParam = one(query.repo)
  const since = one(query.since)
  if (!repoParam && !since) redirect(`/repositories/add?since=${encodeURIComponent(new Date().toISOString())}`)

  const [repos, progress] = await Promise.all([listRepositories(), store.listProgress()])
  const runs = since ? progress.filter((p) => p.startedAt >= since && progressState(p) !== "done") : []
  const landed = since ? repos.filter((r) => (r.scannedAt ?? "") >= since) : []
  const repo = repos.find((r) => r.id === (repoParam ?? landed[0]?.id))
  const waiting = !repo || runs.some((r) => progressState(r) === "running")

  return (
    <>
      <PageHeader
        title={repo ? repo.name : "Add repository"}
        description={repo ? "What this repository uses, what is already connected and which views fit it." : "Scan a repository with your AI agent — its integrations and suggested views show up here as soon as the scan lands."}
        actions={
          <Button asChild size="sm" variant="outline">
            <Link href="/repositories">All repositories</Link>
          </Button>
        }
      />
      {waiting && <RefreshWhileWaiting intervalMs={runs.length ? 2000 : 3000} />}
      <div className="max-w-5xl space-y-6 p-6">
        {runs
          .filter((r) => r.repoId !== repo?.id || progressState(r) === "running")
          .map((r) => (
            <ScanProgressCard
              key={r.repoId}
              progress={r}
              removable={false}
              mark={<RepoMark repoId={r.repoId} name={r.repoName ?? r.repoId} />}
              style={repoStyle(r.repoId)}
              className="border-t-4 border-(--repo)"
            />
          ))}

        {repo ? (
          <>
            <div style={repoStyle(repo.id)} className="flex flex-wrap items-center gap-4 rounded-xl border border-(--repo)/40 bg-(--repo)/5 px-5 py-4">
              <RepoMark repoId={repo.id} name={repo.name} />
              <div className="min-w-0 flex-1 text-sm">
                <p className="flex items-center gap-1.5 font-medium">
                  <Check className="size-4 text-success" /> {repo.name} is scanned
                </p>
                <p className="text-muted-foreground">
                  <code>{repo.id}</code> · {repo.integrations.length} {repo.integrations.length === 1 ? "integration" : "integrations"} found
                </p>
              </div>
              <Button asChild size="sm" variant="outline">
                <Link href="/repositories/add"><Plus data-icon="inline-start" /> Add another</Link>
              </Button>
              <Button asChild size="sm">
                <Link href="/">Done <ArrowRight data-icon="inline-end" /></Link>
              </Button>
            </div>
            <RepoIntegrations repoId={repo.id} />
          </>
        ) : (
          <>
            {!runs.length && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <span className="size-2 rounded-full bg-signal motion-safe:animate-pulse" /> Waiting for a scan — run one of these in the repository you want to add:
              </p>
            )}
            <HowToScan />
          </>
        )}
      </div>
    </>
  )
}
