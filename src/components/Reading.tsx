import { retrieve, evidence } from '../../supabase/functions/_shared/evidence'
export function Reading({ question }: { question?: string }) {
  const rows = question === undefined ? evidence : retrieve(question)
  if (!rows.length) return null
  return (
    <details className="mt-3 text-sm text-fog">
      <summary className="cursor-pointer text-lime">Related research · {rows.length}</summary>
      <p>General background. Individual plans include app assumptions.</p>
      {rows.map((row) => (
        <article key={row.pmid} className="mt-3 border-t border-line pt-2">
          <a
            href={'https://pubmed.ncbi.nlm.nih.gov/' + row.pmid + '/'}
            target="_blank"
            rel="noreferrer"
            className="text-white underline"
          >
            {row.study}
          </a>
          <p>
            {row.author} · {row.date} · PMID {row.pmid}
          </p>
          <p>{row.claim}</p>
        </article>
      ))}
    </details>
  )
}
