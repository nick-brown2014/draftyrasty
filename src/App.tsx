import { useEffect, useState } from 'react'
import { Link, NavLink, Route, Routes, useLocation, useParams } from 'react-router'
import { Admin } from './admin'
import { Constitution, LoadState, scrollToFragment } from './archive'
import { formatDate } from './content'
import type { Post } from './league-data'
import { LeagueMarkdown } from './Markdown'
import { Proposals } from './proposals'
import { useRemote } from './remote'
import { Standings } from './standings'

const links = [
  ['/', 'Home'],
  ['/blog', 'Blog'],
  ['/constitution', 'Constitution'],
  ['/standings', 'Historical Standings'],
  ['/proposals', 'Proposals'],
]

function Brand() {
  return <Link className="brand" to="/">
    <svg viewBox="0 0 32 32" width="35" height="35" fill="none" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="currentColor" />
      <path d="M7 25c0-11 7-18 18-18 0 11-7 18-18 18Z" stroke="#f8f5ed" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="m12 20 8-8m-6 3 3 3m0-6 3 3" stroke="#f8f5ed" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
    <span><strong>Drafty Rasty</strong><small>FANTASY FOOTBALL</small></span>
  </Link>
}

function Header() {
  const [open, setOpen] = useState(false)
  return <header className="site-header">
    <div className="frame header-inner">
      <Brand />
      <button type="button" className="menu-button" aria-expanded={open} aria-controls="navigation" onClick={() => setOpen(!open)}>{open ? 'Close' : 'Menu'}</button>
      <nav className={open ? 'site-nav is-open' : 'site-nav'} id="navigation" aria-label="Main navigation">
        {links.map(([to, label]) => <NavLink key={to} to={to} end={to === '/'} onClick={() => setOpen(false)}>{label}</NavLink>)}
      </nav>
    </div>
  </header>
}

function Meta({ post }: { post: Post }) {
  return <p className="post-meta"><time dateTime={post.date}>{formatDate(post.date)}</time><span>{post.author}</span></p>
}

export function PostList({ entries }: { entries: Post[] }) {
  if (!entries.length) return <p className="muted">No recaps have been published here yet.</p>
  return <ul className="post-list">{entries.map((post) => <li key={post.slug}>
    <Link to={`/blog/${post.slug}`}>
      <div><Meta post={post} /><h3>{post.title}</h3></div>
      <span className="arrow" aria-hidden="true">↗</span>
    </Link>
  </li>)}</ul>
}

export function HomePosts({ posts }: { posts: Post[] }) {
  const [latest, ...older] = posts
  return <>
    {latest && <article className="panel featured">
      <p className="eyebrow"><span className="accent-dot" /> Latest recap · Pinned</p>
      <h2><Link to={`/blog/${latest.slug}`}>{latest.title}</Link></h2>
      <Meta post={latest} />
      <LeagueMarkdown>{latest.body}</LeagueMarkdown>
    </article>}
    <aside className="panel" aria-labelledby="from-the-blog">
      <p className="eyebrow">The archive</p>
      <h2 id="from-the-blog">From the blog</h2>
      <PostList entries={older} />
      <Link className="inline-link" to="/blog">See all posts <span aria-hidden="true">→</span></Link>
    </aside>
  </>
}

function Home() {
  const { data, error, retry } = useRemote<{ posts: Post[] }>('/api/posts')
  return <>
    <section className="hero">
      <div className="hero-content">
        <p className="eyebrow">Fantasy football league</p>
        <h1>Drafty<br />Rasty.</h1>
        <p>League recaps, the rulebook, and the record of who earned bragging rights.</p>
        <Link className="hero-link" to="/standings">View the standings <span aria-hidden="true">↗</span></Link>
      </div>
      <div className="field" aria-hidden="true">
        <div className="field-stripes"><span>40</span><span>50</span><span>40</span></div>
        <svg viewBox="0 0 300 210" className="play-diagram" fill="none">
          <path d="M25 175h250" stroke="currentColor" strokeDasharray="3 8" opacity=".5" />
          <path d="M76 173V122l70-58V41m-11 12 11-12 11 12M154 173v-35l49-43h41m-11-11 11 11-11 11M225 173v-34" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="76" cy="174" r="8" fill="#213e31" stroke="currentColor" strokeWidth="3" />
          <circle cx="154" cy="174" r="8" fill="#213e31" stroke="currentColor" strokeWidth="3" />
          <circle cx="225" cy="174" r="8" fill="#213e31" stroke="currentColor" strokeWidth="3" />
          <path d="m87 54 18 18m0-18L87 72m122-25 18 18m0-18-18 18m-95 39 18 18m0-18-18 18" stroke="#efb48b" strokeWidth="3" strokeLinecap="round" />
        </svg>
      </div>
    </section>
    <div className="home-grid">
      {data ? <HomePosts posts={data.posts} /> : <LoadState error={error} retry={retry} />}
    </div>
  </>
}

function Blog() {
  const { data, error, retry } = useRemote<{ posts: Post[] }>('/api/posts')
  return <section className="reading-width">
    <header className="page-heading">
      <p className="eyebrow">The archive</p>
      <h1>League blog</h1>
      <p>Draft-night notes, playoff previews, and the recaps worth keeping.</p>
    </header>
    {data
      ? <div className="panel"><h2>All posts</h2><PostList entries={data.posts} /></div>
      : <LoadState error={error} retry={retry} />}
  </section>
}

function PostPage() {
  const { slug } = useParams()
  const { data, error, retry } = useRemote<{ posts: Post[] }>('/api/posts')
  if (!data) return <LoadState error={error} retry={retry} />
  return <PostView posts={data.posts} slug={slug} />
}

export function PostView({ posts, slug }: { posts: Post[]; slug?: string }) {
  const post = posts.find((entry) => entry.slug === slug)
  if (!post) return <NotFound />
  return <article className="reading-width">
    <header className="page-heading">
      <Link className="inline-link" to="/blog">← Back to the blog</Link>
      <h1>{post.title}</h1>
      <Meta post={post} />
    </header>
    <div className="panel"><LeagueMarkdown>{post.body}</LeagueMarkdown></div>
  </article>
}

function NotFound() {
  return <section className="page-heading"><p className="eyebrow">404</p><h1>Page not found</h1><Link className="inline-link" to="/">← Back to home</Link></section>
}

export function App() {
  const { pathname, hash } = useLocation()
  useEffect(() => {
    if (hash) scrollToFragment(hash)
    else window.scrollTo(0, 0)
  }, [pathname, hash])
  return <>
    <a className="skip-link" href="#main-content">Skip to content</a>
    <Header key={pathname} />
    <main className="frame main" id="main-content" tabIndex={-1}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/blog" element={<Blog />} />
        <Route path="/blog/:slug" element={<PostPage />} />
        <Route path="/constitution" element={<Constitution />} />
        <Route path="/standings" element={<Standings />} />
        <Route path="/proposals" element={<Proposals />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </main>
    <footer className="frame site-footer"><strong>Drafty Rasty</strong><Link to="/admin">Commissioner admin</Link></footer>
  </>
}
