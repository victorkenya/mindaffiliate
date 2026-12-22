#!/usr/bin/env python3
"""Add the MindAffiliate tab to the mindfulmarketing.co.ke flagship build.

The flagship site has no source repository: only its compiled Vite bundle is
deployed (Worker "mindful-marketing-solutions", static assets only). This script
patches that bundle in place so it can be re-applied after any future rebuild:

  python3 flagship/patch_nav.py <dir with index.html and assets/>  <out dir>

It (1) appends MindAffiliate to the header nav array, used by the desktop nav
and the mobile drawer, (2) renders that item as a pill with a text "New" badge
(desktop) or a full-width row with a descriptor (mobile), (3) adds
"MindAffiliate portal" to the footer Explore list, (4) appends the styles, and
(5) writes content-hashed asset names and an updated index.html.
Every replacement must match exactly once, or the script stops without output.
"""
import hashlib
import pathlib
import re
import sys

PORTAL = "https://affiliate.mindfulmarketing.co.ke/"

src, out = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
html = (src / "index.html").read_text()
js_name = re.search(r'src="/assets/(index-[^"]+\.js)"', html).group(1)
css_name = re.search(r'href="/assets/(index-[^"]+\.css)"', html).group(1)
js = (src / "assets" / js_name).read_text()
css = (src / "assets" / css_name).read_text()


def once(text, old, new, label):
    n = text.count(old)
    if n != 1:
        sys.exit(f"patch '{label}': expected 1 match, found {n}. Bundle changed; update the patch.")
    return text.replace(old, new)


# 1. Header nav data (desktop + mobile drawer share this array).
js = once(
    js,
    "{label:`Contact`,href:`#contact`}];function Oe(",
    "{label:`Contact`,href:`#contact`},{label:`MindAffiliate`,href:`" + PORTAL + "?ref=mm-nav`,ext:!0,"
    "desc:`Affiliate tracking for brands and creators`}];function Oe(",
    "nav data",
)

# 2. Desktop nav item: product pill with a visible "New" text badge.
desk_old = ("children:De.map(e=>(0,E.jsx)(`a`,{href:e.href,className:`text-sm text-muted-foreground "
            "transition-colors hover:text-foreground`,children:e.label},e.href))")
desk_new = ("children:De.map(e=>e.ext?(0,E.jsxs)(`a`,{href:e.href,className:`mm-navtab`,"
            "children:[e.label,(0,E.jsx)(`span`,{className:`mm-new`,children:`New`})]},e.href):"
            "(0,E.jsx)(`a`,{href:e.href,className:`text-sm text-muted-foreground "
            "transition-colors hover:text-foreground`,children:e.label},e.href))")
js = once(js, desk_old, desk_new, "desktop nav")

# 3. Mobile drawer item: full-width row with descriptor.
mob_old = ("children:De.map(e=>(0,E.jsx)(`a`,{href:e.href,onClick:()=>a(!1),className:`rounded-lg px-2 "
           "py-2.5 text-sm text-foreground transition-colors hover:bg-secondary`,children:e.label},e.href))")
mob_new = ("children:De.map(e=>e.ext?(0,E.jsxs)(`a`,{href:e.href,onClick:()=>a(!1),className:`mm-navrow`,"
           "children:[(0,E.jsxs)(`span`,{className:`mm-navrow-t`,children:[e.label,(0,E.jsx)(`span`,"
           "{className:`mm-new`,children:`New`})]}),(0,E.jsx)(`span`,{className:`mm-navrow-d`,children:e.desc})]},"
           "e.href):(0,E.jsx)(`a`,{href:e.href,onClick:()=>a(!1),className:`rounded-lg px-2 py-2.5 text-sm "
           "text-foreground transition-colors hover:bg-secondary`,children:e.label},e.href))")
js = once(js, mob_old, mob_new, "mobile nav")

# 4. Footer Explore list.
js = once(
    js,
    "{label:`Start a brief`,href:`#contact`}].map(",
    "{label:`Start a brief`,href:`#contact`},{label:`MindAffiliate portal`,href:`" + PORTAL + "?ref=mm-footer`}].map(",
    "footer",
)

# 5. Styles (uses the site's own theme tokens, so light and dark modes both work).
css += """
/* MindAffiliate cross-link (flagship patch) */
.mm-navtab{display:inline-flex;align-items:center;gap:.5rem;padding:.375rem .5rem .375rem .875rem;border:1px solid var(--primary);border-radius:999px;color:var(--primary);font-size:.875rem;font-weight:600;line-height:1.25rem;text-decoration:none;transition:background-color .15s,color .15s}
.mm-navtab:hover{background:var(--primary);color:var(--primary-foreground)}
.mm-navtab:focus-visible,.mm-navrow:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
.mm-new{display:inline-block;padding:.125rem .45rem;border-radius:999px;background:var(--accent);color:var(--accent-foreground);font-size:.6875rem;font-weight:700;letter-spacing:.04em;text-transform:uppercase;line-height:1rem}
.mm-navrow{display:flex;flex-direction:column;gap:.125rem;margin-top:.25rem;padding:.75rem;border:1px solid var(--primary);border-radius:.75rem;color:var(--foreground);text-decoration:none}
.mm-navrow:hover{background:var(--secondary)}
.mm-navrow-t{display:flex;align-items:center;gap:.5rem;font-size:.875rem;font-weight:600;color:var(--primary)}
.mm-navrow-d{font-size:.75rem;color:var(--muted-foreground)}
header a,header button{white-space:nowrap}
@media (min-width:1024px) and (max-width:1279px){header nav[aria-label=Primary]{gap:.875rem}.mm-navtab{padding:.375rem .75rem}.mm-navtab .mm-new{display:none}}
"""

h = lambda s: hashlib.sha256(s.encode()).hexdigest()[:8]
new_js, new_css = f"index-mm{h(js)}.js", f"index-mm{h(css)}.css"
html = html.replace(f"/assets/{js_name}", f"/assets/{new_js}").replace(f"/assets/{css_name}", f"/assets/{new_css}")

(out / "assets").mkdir(parents=True, exist_ok=True)
(out / "index.html").write_text(html)
(out / "assets" / new_js).write_text(js)
(out / "assets" / new_css).write_text(css)
print(new_js, new_css)
