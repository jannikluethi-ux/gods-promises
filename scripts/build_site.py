#!/usr/bin/env python3
"""Dependency-free static build. Production and legacy migration NEVER share output.

Each build joins current catalog spans, WEB source and reviewed explanations.
No generated HTML is committed; missing/duplicate source entries fail the build.
"""
from __future__ import annotations

import argparse
from collections import defaultdict
from copy import deepcopy
from functools import lru_cache
import hashlib
from html import escape
import json
import math
import os
from pathlib import Path
import re
import shutil
import sys
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = "https://hispromisedaily.com"
# Public project URL for his-promise-daily (Zurich). Overridden by SUPABASE_URL when set.
# The anon/publishable key is never hardcoded; the service-role key is never read here.
PUBLIC_SUPABASE_URL = "https://ixxeidpdgktzvcbucosq.supabase.co"
NAME = "His Promise Daily"
PAGE_SIZE = 30
SOURCE_PAGES = ("index.html", "terms.html", "privacy.html", "about.html", "contact.html",
                "support.html", "login.html", "me.html")
PRIVATE_PAGES = {"login.html", "me.html"}
HOME_TITLE = "His Promise Daily – God's promises in the Bible, one verse a day"
HOME_DESCRIPTION = ("A free daily Bible verse and searchable catalog of God's promises in Scripture "
                    "(World English Bible), with short explanations by book, feeling, and topic.")
OG_IMAGE_PATH = "/og-image.png"
OG_IMAGE_WIDTH = 1200
OG_IMAGE_HEIGHT = 630
SHARE_IMAGE_WIDTH = 1080
SHARE_IMAGE_HEIGHT = 1080
META_DESCRIPTION_LIMIT = 155
TITLE_LIMIT = 70


def html(value):
    """Escape text and quoted attributes, including both quote types."""
    return escape(str(value), quote=True)


def json_script(value):
    # JSON is embedded in raw HTML script text: prevent </script> and Unicode separators.
    return (json.dumps(value, ensure_ascii=False).replace("&", "\\u0026")
            .replace("<", "\\u003c").replace(">", "\\u003e")
            .replace("\u2028", "\\u2028").replace("\u2029", "\\u2029"))


def slug(value):
    result = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")
    if not result:
        raise ValueError(f"Empty URL slug: {value!r}")
    return result


def canonical(path):
    if not path.startswith("/") or "?" in path or "#" in path or "//" in path:
        raise ValueError(f"Invalid public path: {path}")
    return ORIGIN + path


def meta_description(text, limit=META_DESCRIPTION_LIMIT):
    """One-line meta description, truncated on a word boundary without rewriting sense."""
    cleaned = " ".join(str(text).split())
    if len(cleaned) <= limit:
        return cleaned
    cut = cleaned[: max(1, limit - 1)].rsplit(" ", 1)[0].rstrip(" ,.;:")
    if not cut:
        cut = cleaned[: max(1, limit - 1)]
    return cut + "…"


def _one_line(text):
    return " ".join(str(text).split())


def _first_sentence(text):
    """First sentence of a text on one line (splits after ., ! or ?)."""
    return re.split(r"(?<=[.!?])\s+", _one_line(text), maxsplit=1)[0]


# Hand-picked title quotes for the 50 highest-traffic verse pages (Search
# Console, last 3 months to 2026-12-25). The automatic opening-words quote
# buries the recognisable line of famous passages mid-passage, so for these
# pages the quote is the passage's best-known clause instead. Every clause is
# a verbatim substring of the entry's WEB text (first letter may be
# capitalised, trailing punctuation dropped) - never a paraphrase and never
# KJV wording. test_seo.py enforces the verbatim rule. Where a clause cannot
# fit the title budget with the brand segment, the brand is dropped, exactly
# as the automatic path already does for long openings.
TITLE_QUOTE_OVERRIDES = {
    "1co-13-4-8": "Love is patient and is kind",
    "num-6-24-26": "The LORD bless you, and keep you",
    "1co-6-19-20": "Your body is a temple of the Holy Spirit",
    "isa-49-24-26": "I will save your children",
    "2ti-4-7-8": "I have fought the good fight",
    "isa-55-8-9": "My thoughts are not your thoughts",
    "php-4-11-13": "I can do all things through Christ",
    "1co-16-13-14": "Stand firm in the faith",
    "rom-5-3-5": "Hope doesn’t disappoint us",
    "jhn-3-3-5": "Unless one is born anew",
    "eph-1-13-14": "Sealed with the promised Holy Spirit",
    "2co-12-9-10": "My grace is sufficient for you",
    "psa-27-13-14": "Wait for the LORD",
    "mat-28-18-20": "I am with you always",
    "hab-3-17-19": "I will rejoice in the LORD",
    "eph-4-22-24": "Put on the new man",
    "jer-9-23-24": "Let him who glories glory in this",
    "heb-8-10-12": "I will be their God",
    "eph-2-8-10": "By grace you have been saved through faith",
    "deu-6-4-5": "Hear, Israel: The LORD is our God",
    "1pe-1-18-19": "With precious blood",
    "php-4-6-7": "In nothing be anxious",
    "eph-3-16-19": "Rooted and grounded in love",
    "isa-45-2-3": "I will go before you",
    "deu-31-8": "He will not fail you nor forsake you",
    "jas-4-6-8": "Draw near to God, and he will draw near to you",
    "psa-3-5-6": "For the LORD sustains me",
    "gen-9-12-16": "I set my rainbow in the cloud",
    "mat-25-40": "You did it to one of the least of these",
    "2co-4-16-18": "Our inward person is renewed day by day",
    "rev-12-10-11": "They overcame him because of the Lamb’s blood",
    "mat-7-24-25": "A wise man who built his house on the rock",
    "isa-61-10-11": "He has clothed me with the garments of salvation",
    "isa-49-8-10": "They shall not hunger nor thirst",
    "jer-31-16-17": "There is hope for your latter end",
    "jer-17-7-8": "Blessed is the man who trusts in the LORD",
    "mat-16-18-19": "The gates of Hades will not prevail against it",
    "1ti-6-12": "Fight the good fight of faith",
    "php-3-20-21": "Our citizenship is in heaven",
    "psa-43-3-5": "Hope in God! For I shall still praise him",
    "isa-41-8-10": "Don’t you be afraid, for I am with you",
    "mat-18-19-20": "Two or three are gathered together in my name",
    "jhn-13-34-35": "A new commandment I give to you",
    "heb-13-20-21": "Now may the God of peace",
    "isa-58-9-11": "The LORD will guide you continually",
    "psa-144-1-2": "Blessed be the LORD, my rock",
    "jhn-15-12-13": "Greater love has no one than this",
    "rom-8-26-27": "The Spirit also helps our weaknesses",
    "isa-40-28-31": "They will mount up with wings like eagles",
    "jas-1-19-20": "Be swift to hear, slow to speak, and slow to anger",
}


def verse_title(entry):
    """'{Reference} — "{opening words of the verse}" | His Promise Daily'.

    The opening is the first 6-9 words of the WEB text (fewer when the length
    budget forces it), preferring a whole clause when one ends inside that
    window. The brand segment is dropped only when even a short opening
    cannot fit. A verse that itself opens with a quote keeps its own quote
    instead of gaining a second one. Entries in TITLE_QUOTE_OVERRIDES use
    their hand-picked clause instead of the automatic opening.
    """
    reference = entry["reference"]
    override = TITLE_QUOTE_OVERRIDES.get(entry["id"])
    if override:
        quoted = override if override.startswith(("“", '"')) else f'"{override}"'
        for brand in (f" | {NAME}", ""):
            title = f"{reference} — {quoted}{brand}"
            if len(title) <= TITLE_LIMIT:
                return title
        return f"{reference} — {quoted}"
    words = _one_line(entry["text"]).split(" ")
    widest = min(9, len(words))
    preferred = widest
    for count in range(4, widest + 1):
        if words[count - 1].endswith((".", ";", ":")):
            preferred = count
            break
    counts = [preferred] + [n for n in range(widest, 3, -1) if n != preferred]
    for brand in (f" | {NAME}", ""):
        for count in counts:
            opening = " ".join(words[:count])
            quoted = opening if opening.startswith(("“", '"')) else f'"{opening}"'
            title = f"{reference} — {quoted}{brand}"
            if len(title) <= TITLE_LIMIT:
                return title
    return f"{reference} — {' '.join(words[:3])}"


def verse_description(entry):
    """Verse text first (what searchers typed), then the explanation's opening.

    The reference rides at the end as a citation so parallel passages with
    identical text (e.g. Matthew 24:35 / Mark 13:31) stay unique. Falls back
    to a fixed invitation when verse + explanation opening would make too
    thin a description (very short verses).
    """
    reference = entry["reference"]
    override = TITLE_QUOTE_OVERRIDES.get(entry["id"])
    if override:
        # Open with the hand-picked clause (what searchers typed), then the
        # explanation's opening; the citation keeps the description unique.
        sentence = meta_description(
            _first_sentence(entry["explanation"]),
            min(72, META_DESCRIPTION_LIMIT - len(override) - len(reference) - 4))
        separator = " " if override.endswith((".", "!", "?")) else ". "
        candidate = f"{override}{separator}{sentence} ({reference})"
        if len(candidate) >= 110:
            return candidate
        tail = "Read what this promise means and why it matters — His Promise Daily."
        separator = " " if override.endswith((".", "!", "?")) else ". "
        return f"{reference}: {override}{separator}{tail}"
    sentence = meta_description(_first_sentence(entry["explanation"]), 72)
    verse = meta_description(entry["text"],
                             META_DESCRIPTION_LIMIT - len(sentence) - len(reference) - 4)
    candidate = f"{verse} {sentence} ({reference})"
    if len(candidate) >= 110:
        return candidate
    tail = "Read what this promise means and why it matters — His Promise Daily."
    verse = meta_description(entry["text"],
                             META_DESCRIPTION_LIMIT - len(reference) - len(tail) - 4)
    separator = " " if verse.endswith(("…", ".", "!", "?")) else ". "
    return f"{reference}: {verse}{separator}{tail}"


def _plural(count, word):
    return word if count == 1 else word + "s"


def listing_title(kind, value, count, page):
    if kind == "books":
        title = f"Bible Promises in {value} — {count} {_plural(count, 'Promise')} | {NAME}"
    else:
        label = value.replace("-", " ").title()
        title = (f"Bible Promises About {label} — {count} {_plural(count, 'Verse')} "
                 f"to Read | {NAME}")
    if page > 1:
        title = title.replace(f" | {NAME}", f" (Page {page}) | {NAME}")
    return title


def listing_description(kind, value, entries, page):
    """'{N} Bible promises about/in {label}: {first references of this page}. …'

    References shrink from 3 to 1 before the invitation tail is ever cut, so
    the sentence stays whole; pagination pages cite their own first verses,
    which also keeps every description unique.
    """
    count = len(entries)
    start = (page - 1) * PAGE_SIZE
    page_entries = entries[start:start + PAGE_SIZE]
    if kind == "books":
        lead = f"{count} Bible {_plural(count, 'promise')} in {value}: "
    else:
        lead = f"{count} Bible {_plural(count, 'promise')} about {value.replace('-', ' ')}: "
    tail = (" Read each verse with a short explanation — and get one promise "
            "in your inbox every morning.")
    for take in (3, 2, 1):
        refs = ", ".join(e["reference"] for e in page_entries[:take])
        description = f"{lead}{refs}.{tail}"
        if len(description) <= META_DESCRIPTION_LIMIT:
            return description
    return meta_description(f"{lead}{page_entries[0]['reference']}.{tail}")


def publisher_org():
    return {"@type": "Organization", "name": NAME, "url": ORIGIN + "/"}


def website_json_ld():
    # Homepage search is client-side only (no stable query-URL template), so omit SearchAction.
    return {
        "@context": "https://schema.org",
        "@graph": [
            {"@type": "WebSite", "name": NAME, "url": ORIGIN + "/", "publisher": publisher_org()},
            {**publisher_org(), "@id": ORIGIN + "/#organization"},
        ],
    }


def share_image_path(entry, root=ROOT):
    """Public PNG for one verse. The query does not change the verse page URL."""
    return f"/api/og?id={entry['id']}&v={explain_version(root)}"


def wallpaper_path(entry, root=ROOT):
    """Phone-wallpaper PNG (1080x1920) for one verse, from the same endpoint."""
    return f"/api/og?id={entry['id']}&format=wallpaper&v={explain_version(root)}"


def absolute_url(path):
    if not path.startswith("/") or "#" in path or path.startswith("//"):
        raise ValueError(f"Invalid public path: {path}")
    return ORIGIN + path


def verse_json_ld(entry, title, description, path, image=None):
    data = {
        "@context": "https://schema.org",
        "@type": "Article",
        "headline": title,
        "name": entry["reference"],
        "description": description,
        "url": canonical(path),
        "inLanguage": "en",
        "isPartOf": {"@type": "WebSite", "name": NAME, "url": ORIGIN + "/"},
        "publisher": publisher_org(),
    }
    if image:
        data["image"] = image
    return data



@lru_cache(maxsize=None)
def explain_version(root=ROOT):
    """The explanation cache/version id the live cards use (single source: js/ui-shared.js)."""
    source = (root / "js/ui-shared.js").read_text(encoding="utf-8")
    match = re.search(r'const EXPLAIN_VERSION = "([a-z0-9][a-z0-9._-]{0,39})"', source)
    if not match:
        raise ValueError("EXPLAIN_VERSION not found in js/ui-shared.js")
    return match.group(1)


def asset_digest(root, name):
    return hashlib.sha256((root / name).read_bytes()).hexdigest()[:12]


def load_records(root=ROOT):
    catalog = json.loads((root / "promises.json").read_text(encoding="utf-8"))
    records = deepcopy(catalog["promises"])
    explanations = json.loads((root / "data/explanations.json").read_text(encoding="utf-8"))
    web = json.loads((root / "scripts/web_index.json").read_text(encoding="utf-8"))
    ids = [entry["id"] for entry in records]
    if not records or len(ids) != len(set(ids)):
        raise ValueError("Empty catalog or duplicate promise IDs")
    if set(ids) != set(explanations):
        raise ValueError("Explanation IDs and current catalog IDs must match exactly")
    for entry in records:
        if not re.fullmatch(r"[a-z0-9]+(?:-[0-9]+){2,3}", entry["id"]):
            raise ValueError(f"Unsafe promise ID: {entry['id']}")
        for field in ("reference", "book"):
            if not isinstance(entry[field], str) or not entry[field].strip():
                raise ValueError(f"Missing {field}: {entry['id']}")
        start, end = entry["verseStart"], entry["verseEnd"]
        if not all(type(n) is int and n > 0 for n in (entry["chapter"], start, end)) or end < start:
            raise ValueError(f"Invalid Scripture span: {entry['id']}")
        text = [web[f"{entry['book']}|{entry['chapter']}|{n}"] for n in range(start, end + 1)]
        if not all(isinstance(t, str) and t.strip() for t in text):
            raise ValueError(f"Missing WEB text: {entry['id']}")
        # Do not trim/rewrite Scripture or explanations. This is the same span join as the catalog builder.
        entry["text"] = " ".join(text)
        explanation = explanations[entry["id"]]
        if not isinstance(explanation, str) or not explanation.strip():
            raise ValueError(f"Missing explanation: {entry['id']}")
        entry["explanation"] = explanation
        if not isinstance(entry["themes"], list) or not all(isinstance(t, str) and t for t in entry["themes"]):
            raise ValueError(f"Invalid themes: {entry['id']}")
    return catalog, records


def metadata(title, description, path, noindex=False, website=False, json_ld=None, og_type="website",
              image_path=None, image_width=None, image_height=None):
    url = canonical(path)
    image = absolute_url(image_path or OG_IMAGE_PATH)
    image_width = OG_IMAGE_WIDTH if image_width is None else image_width
    image_height = OG_IMAGE_HEIGHT if image_height is None else image_height
    tags = [f'<title>{html(title)}</title>',
            f'<meta name="description" content="{html(description)}" />',
            f'<link rel="canonical" href="{html(url)}" />',
            '<meta name="robots" content="noindex, follow" />' if noindex else '',
            f'<meta property="og:type" content="{html(og_type)}" />',
            f'<meta property="og:site_name" content="{NAME}" />',
            f'<meta property="og:title" content="{html(title)}" />',
            f'<meta property="og:description" content="{html(description)}" />',
            f'<meta property="og:url" content="{html(url)}" />',
            f'<meta property="og:image" content="{html(image)}" />',
            f'<meta property="og:image:width" content="{image_width}" />',
            f'<meta property="og:image:height" content="{image_height}" />',
            '<meta name="twitter:card" content="summary_large_image" />',
            f'<meta name="twitter:title" content="{html(title)}" />',
            f'<meta name="twitter:description" content="{html(description)}" />',
            f'<meta name="twitter:image" content="{html(image)}" />']
    payload = website_json_ld() if website else json_ld
    if payload is not None:
        tags.append(f'<script type="application/ld+json">{json_script(payload)}</script>')
    return "\n    ".join(t for t in tags if t)


def source_page(name, root=ROOT):
    source = (root / name).read_text(encoding="utf-8")
    title = re.search(r"<title>(.*?)</title>", source, re.S).group(1)
    description = re.search(r'<meta\s+name="description"\s+content="([^"]*)"\s*/?>', source, re.S).group(1)
    if name == "index.html":
        title, description = HOME_TITLE, HOME_DESCRIPTION
    # Existing source titles/descriptions use text without HTML entities.
    source = re.sub(r"\s*<title>.*?</title>", "", source, flags=re.S)
    source = re.sub(r'\s*<meta\s+name="description"\s+content="[^"]*"\s*/?>', "", source, flags=re.S)
    path = "/" if name == "index.html" else "/" + name
    return source.replace("</head>", metadata(title, description, path, name in PRIVATE_PAGES,
                                            name == "index.html") + "\n  </head>")


def verse_path(entry):
    return f"/verses/{entry['id']}.html"


def listing_path(kind, value, page=1):
    suffix = "" if page == 1 else f"-{page}"
    return f"/browse/{kind}/{slug(value)}{suffix}.html"


def groups_for(records):
    books, topics = defaultdict(list), defaultdict(list)
    for entry in records:
        books[entry["book"]].append(entry)
        for theme in dict.fromkeys(entry["themes"]):
            topics[theme].append(entry)
    for groups in (books, topics):
        slugs = [slug(value) for value in groups]
        if len(slugs) != len(set(slugs)):
            raise ValueError("Book or topic URL slug collision")
    return books, topics


def page_shell(title, description, path, heading, content, root=ROOT, json_ld=None, og_type="website",
               scripts=(), image_path=None, image_width=None, image_height=None,
               body_class="page-browse"):
    source = (root / "index.html").read_text(encoding="utf-8")
    # Reuse the existing font and favicon, while cache-busting each changed stylesheet by content.
    links = re.findall(r"<link\b[^>]*>", source, re.S)
    links = [link for link in links if 'rel="preconnect"' in link or 'rel="icon"' in link
             or "fonts.googleapis.com/css" in link]
    for name in ("styles.css", "browse.css", "verse-pages.css"):
        links.append(f'<link rel="stylesheet" href="/{name}?v={asset_digest(root, name)}" />')
    links.append('<link rel="manifest" href="/manifest.webmanifest" />')
    links.append('<meta name="theme-color" content="#f2ead8" />')
    links.append('<link rel="apple-touch-icon" href="/icons/icon-192.png" />')
    # Deferred page scripts. Verse pages load share, feedback, the shared
    # subscribe handler, and the service worker.
    links.extend(f'<script src="/{name}?v={asset_digest(root, name)}" defer></script>' for name in scripts)
    return f'''<!DOCTYPE html>
<html lang="en" class="theme-light">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    {metadata(title, description, path, json_ld=json_ld, og_type=og_type, image_path=image_path, image_width=image_width, image_height=image_height)}
    {chr(10).join(links)}
  </head>
  <body class="{html(body_class)}">
    <a class="skip-link" href="#main">Skip to content</a>
    <header class="site-header site-header--compact"><div class="header-bar">
      <a class="brand-link" href="/">{NAME}</a>
      <nav aria-label="Main"><a href="/">Search</a> · <a href="/browse/">Browse</a></nav>
      <div class="header-social">
        <a href="https://www.instagram.com/hispromise.daily/" target="_blank" rel="noopener" aria-label="Instagram" title="Instagram"><svg class="social-icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M7.0301.084c-1.2768.0602-2.1487.264-2.911.5634-.7888.3075-1.4575.72-2.1228 1.3877-.6652.6677-1.075 1.3368-1.3802 2.127-.2954.7638-.4956 1.6365-.552 2.914-.0564 1.2775-.0689 1.6882-.0626 4.947.0062 3.2586.0206 3.6671.0825 4.9473.061 1.2765.264 2.1482.5635 2.9107.308.7889.72 1.4573 1.388 2.1228.6679.6655 1.3365 1.0743 2.1285 1.38.7632.295 1.6361.4961 2.9134.552 1.2773.056 1.6884.069 4.9462.0627 3.2578-.0062 3.668-.0207 4.9478-.0814 1.28-.0607 2.147-.2652 2.9098-.5633.7889-.3086 1.4578-.72 2.1228-1.3881.665-.6682 1.0745-1.3378 1.3795-2.1284.2957-.7632.4966-1.636.552-2.9124.056-1.2809.0692-1.6898.063-4.948-.0063-3.2583-.021-3.6668-.0817-4.9465-.0607-1.2797-.264-2.1487-.5633-2.9117-.3084-.7889-.72-1.4568-1.3876-2.1228C21.2982 1.33 20.628.9208 19.8378.6165 19.074.321 18.2017.1197 16.9244.0645 15.6471.0093 15.236-.005 11.977.0014 8.718.0076 8.31.0215 7.0301.0839m.1402 21.6932c-1.17-.0509-1.8053-.2453-2.2287-.408-.5606-.216-.96-.4771-1.3819-.895-.422-.4178-.6811-.8186-.9-1.378-.1644-.4234-.3624-1.058-.4171-2.228-.0595-1.2645-.072-1.6442-.079-4.848-.007-3.2037.0053-3.583.0607-4.848.05-1.169.2456-1.805.408-2.2282.216-.5613.4762-.96.895-1.3816.4188-.4217.8184-.6814 1.3783-.9003.423-.1651 1.0575-.3614 2.227-.4171 1.2655-.06 1.6447-.072 4.848-.079 3.2033-.007 3.5835.005 4.8495.0608 1.169.0508 1.8053.2445 2.228.408.5608.216.96.4754 1.3816.895.4217.4194.6816.8176.9005 1.3787.1653.4217.3617 1.056.4169 2.2263.0602 1.2655.0739 1.645.0796 4.848.0058 3.203-.0055 3.5834-.061 4.848-.051 1.17-.245 1.8055-.408 2.2294-.216.5604-.4763.96-.8954 1.3814-.419.4215-.8181.6811-1.3783.9-.4224.1649-1.0577.3617-2.2262.4174-1.2656.0595-1.6448.072-4.8493.079-3.2045.007-3.5825-.006-4.848-.0608M16.953 5.5864A1.44 1.44 0 1 0 18.39 4.144a1.44 1.44 0 0 0-1.437 1.4424M5.8385 12.012c.0067 3.4032 2.7706 6.1557 6.173 6.1493 3.4026-.0065 6.157-2.7701 6.1506-6.1733-.0065-3.4032-2.771-6.1565-6.174-6.1498-3.403.0067-6.156 2.771-6.1496 6.1738M8 12.0077a4 4 0 1 1 4.008 3.9921A3.9996 3.9996 0 0 1 8 12.0077"/></svg></a>
        <a href="https://www.pinterest.com/hispromisedaily/" target="_blank" rel="noopener" aria-label="Pinterest" title="Pinterest"><svg class="social-icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M12.017 0C5.396 0 .029 5.367.029 11.987c0 5.079 3.158 9.417 7.618 11.162-.105-.949-.199-2.403.041-3.439.219-.937 1.406-5.957 1.406-5.957s-.359-.72-.359-1.781c0-1.663.967-2.911 2.168-2.911 1.024 0 1.518.769 1.518 1.688 0 1.029-.653 2.567-.992 3.992-.285 1.193.6 2.165 1.775 2.165 2.128 0 3.768-2.245 3.768-5.487 0-2.861-2.063-4.869-5.008-4.869-3.41 0-5.409 2.562-5.409 5.199 0 1.033.394 2.143.889 2.741.099.12.112.225.085.345-.09.375-.293 1.199-.334 1.363-.053.225-.172.271-.401.165-1.495-.69-2.433-2.878-2.433-4.646 0-3.776 2.748-7.252 7.92-7.252 4.158 0 7.392 2.967 7.392 6.923 0 4.135-2.607 7.462-6.233 7.462-1.214 0-2.354-.629-2.758-1.379l-.749 2.848c-.269 1.045-1.004 2.352-1.498 3.146 1.123.345 2.306.535 3.55.535 6.607 0 11.985-5.365 11.985-11.987C23.97 5.39 18.592.026 11.985.026L12.017 0z"/></svg></a>
      </div>
    </div></header>
    <main class="wrap catalog-page" id="main">
      <h1>{html(heading)}</h1>
      {content}
    </main>
    <footer class="site-footer">
      <p class="footer-operator">His Promise Daily · Jannik Luethi</p>
      <p>Scripture: World English Bible (WEB, public domain). Explanations are original short summaries, informed by public-domain commentaries.</p>
      <p class="footer-links"><a href="/terms.html">Terms</a> · <a href="/privacy.html">Privacy</a> · <a href="/about.html">About</a> · <a href="/contact.html">Contact</a> · <a class="footer-support" href="/support.html">Support this site</a> · <a href="https://www.instagram.com/hispromise.daily/" target="_blank" rel="noopener"><svg class="social-icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M7.0301.084c-1.2768.0602-2.1487.264-2.911.5634-.7888.3075-1.4575.72-2.1228 1.3877-.6652.6677-1.075 1.3368-1.3802 2.127-.2954.7638-.4956 1.6365-.552 2.914-.0564 1.2775-.0689 1.6882-.0626 4.947.0062 3.2586.0206 3.6671.0825 4.9473.061 1.2765.264 2.1482.5635 2.9107.308.7889.72 1.4573 1.388 2.1228.6679.6655 1.3365 1.0743 2.1285 1.38.7632.295 1.6361.4961 2.9134.552 1.2773.056 1.6884.069 4.9462.0627 3.2578-.0062 3.668-.0207 4.9478-.0814 1.28-.0607 2.147-.2652 2.9098-.5633.7889-.3086 1.4578-.72 2.1228-1.3881.665-.6682 1.0745-1.3378 1.3795-2.1284.2957-.7632.4966-1.636.552-2.9124.056-1.2809.0692-1.6898.063-4.948-.0063-3.2583-.021-3.6668-.0817-4.9465-.0607-1.2797-.264-2.1487-.5633-2.9117-.3084-.7889-.72-1.4568-1.3876-2.1228C21.2982 1.33 20.628.9208 19.8378.6165 19.074.321 18.2017.1197 16.9244.0645 15.6471.0093 15.236-.005 11.977.0014 8.718.0076 8.31.0215 7.0301.0839m.1402 21.6932c-1.17-.0509-1.8053-.2453-2.2287-.408-.5606-.216-.96-.4771-1.3819-.895-.422-.4178-.6811-.8186-.9-1.378-.1644-.4234-.3624-1.058-.4171-2.228-.0595-1.2645-.072-1.6442-.079-4.848-.007-3.2037.0053-3.583.0607-4.848.05-1.169.2456-1.805.408-2.2282.216-.5613.4762-.96.895-1.3816.4188-.4217.8184-.6814 1.3783-.9003.423-.1651 1.0575-.3614 2.227-.4171 1.2655-.06 1.6447-.072 4.848-.079 3.2033-.007 3.5835.005 4.8495.0608 1.169.0508 1.8053.2445 2.228.408.5608.216.96.4754 1.3816.895.4217.4194.6816.8176.9005 1.3787.1653.4217.3617 1.056.4169 2.2263.0602 1.2655.0739 1.645.0796 4.848.0058 3.203-.0055 3.5834-.061 4.848-.051 1.17-.245 1.8055-.408 2.2294-.216.5604-.4763.96-.8954 1.3814-.419.4215-.8181.6811-1.3783.9-.4224.1649-1.0577.3617-2.2262.4174-1.2656.0595-1.6448.072-4.8493.079-3.2045.007-3.5825-.006-4.848-.0608M16.953 5.5864A1.44 1.44 0 1 0 18.39 4.144a1.44 1.44 0 0 0-1.437 1.4424M5.8385 12.012c.0067 3.4032 2.7706 6.1557 6.173 6.1493 3.4026-.0065 6.157-2.7701 6.1506-6.1733-.0065-3.4032-2.771-6.1565-6.174-6.1498-3.403.0067-6.156 2.771-6.1496 6.1738M8 12.0077a4 4 0 1 1 4.008 3.9921A3.9996 3.9996 0 0 1 8 12.0077"/></svg>Instagram</a> · <a href="https://www.pinterest.com/hispromisedaily/" target="_blank" rel="noopener"><svg class="social-icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M12.017 0C5.396 0 .029 5.367.029 11.987c0 5.079 3.158 9.417 7.618 11.162-.105-.949-.199-2.403.041-3.439.219-.937 1.406-5.957 1.406-5.957s-.359-.72-.359-1.781c0-1.663.967-2.911 2.168-2.911 1.024 0 1.518.769 1.518 1.688 0 1.029-.653 2.567-.992 3.992-.285 1.193.6 2.165 1.775 2.165 2.128 0 3.768-2.245 3.768-5.487 0-2.861-2.063-4.869-5.008-4.869-3.41 0-5.409 2.562-5.409 5.199 0 1.033.394 2.143.889 2.741.099.12.112.225.085.345-.09.375-.293 1.199-.334 1.363-.053.225-.172.271-.401.165-1.495-.69-2.433-2.878-2.433-4.646 0-3.776 2.748-7.252 7.92-7.252 4.158 0 7.392 2.967 7.392 6.923 0 4.135-2.607 7.462-6.233 7.462-1.214 0-2.354-.629-2.758-1.379l-.749 2.848c-.269 1.045-1.004 2.352-1.498 3.146 1.123.345 2.306.535 3.55.535 6.607 0 11.985-5.365 11.985-11.987C23.97 5.39 18.592.026 11.985.026L12.017 0z"/></svg>Pinterest</a></p>
    </footer>
  </body>
</html>
'''


# Compact morning-promise signup for verse pages. The markup mirrors the
# homepage form exactly (same ids, classes, honeypot and status line), so
# the shared js/subscribe.js handler drives it unmodified: it posts
# {email, website} to /api/subscribe and speaks the double opt-in wording.
VERSE_SIGNUP_BLOCK = '''<section class="verse-signup" aria-labelledby="verse-signup-heading">
        <h2 id="verse-signup-heading">A promise like this, every morning</h2>
        <p>One Bible promise in your inbox each day. Free, no noise, unsubscribe anytime.</p>
        <form class="subscribe-row" id="subscribe-form" novalidate>
          <label class="sr-only" for="subscribe-email">Email address</label>
          <input id="subscribe-email" type="email" name="email" placeholder="you@example.com" autocomplete="email" spellcheck="false" enterkeyhint="send" required />
          <span class="subscribe-honeypot" aria-hidden="true">
            <label>Leave this field empty<input id="subscribe-website" type="text" name="website" tabindex="-1" autocomplete="off" /></label>
          </span>
          <button type="submit" class="search-submit" id="subscribe-submit">Subscribe</button>
        </form>
        <p class="subscribe-status" id="subscribe-status" role="status" aria-live="polite"></p>
        <p class="subscribe-privacy">Your address is used only for this email. See <a href="/privacy.html">Privacy</a>.</p>
      </section>
      '''


def verse_page(entry, books, root=ROOT):
    reference = entry["reference"]
    title = verse_title(entry)
    description = verse_description(entry)
    topics = "\n        ".join(
        f'<a class="tag" data-theme="{html(t)}" href="{html(listing_path("topics", t))}">{html(t.replace("-", " "))}</a>'
        for t in dict.fromkeys(entry["themes"]))
    siblings = books[entry["book"]]
    position = next(i for i, e in enumerate(siblings) if e["id"] == entry["id"])
    adjacent = []
    for offset, label in ((-1, "Previous"), (1, "Next")):
        i = position + offset
        if 0 <= i < len(siblings):
            e = siblings[i]
            adjacent.append(f'<a href="{verse_path(e)}">{label}: {html(e["reference"])}</a>')
    content = f'''<p class="catalog-crumb"><a href="/browse/">All books and topics</a> / <a href="{html(listing_path('books', entry['book']))}">{html(entry['book'])}</a></p>
      <article class="catalog-verse">
        <blockquote class="card-text">{html(entry['text'])}</blockquote>
        <p class="verse-ref">{html(reference)} <span class="verse-ref-version">· World English Bible (WEB)</span></p>
        <p class="catalog-share"><button type="button" class="share-btn" data-share-id="{html(entry['id'])}" data-share-ref="{html(reference)}">Share</button> <a class="wallpaper-link" href="{absolute_url(wallpaper_path(entry, root))}" download>Phone wallpaper</a></p>
        <section class="verse-explanation" aria-labelledby="explanation-heading"><h2 id="explanation-heading">Explanation</h2>
          <p class="card-explain-text">{html(entry['explanation'])}</p>
          <section class="fb" data-fb-verse="{html(entry['id'])}" data-fb-version="{html(explain_version(root))}" data-fb-source="verse_page" aria-label="Feedback on this explanation"></section></section>
        <p class="catalog-note">The explanation is an original summary, not additional Bible text.</p>
        <nav class="verse-topics" aria-label="Related topics">{topics}</nav>
      </article>
      {VERSE_SIGNUP_BLOCK}<nav class="catalog-pagination" aria-label="More promises in this book">{' · '.join(adjacent)}</nav>
      <p class="verse-today"><a href="/">Read today's promise</a></p>'''
    path = verse_path(entry)
    image = absolute_url(share_image_path(entry, root))
    schema = verse_json_ld(entry, title, description, path, image=image)
    return page_shell(title, description, path, reference, content, root,
                      json_ld=schema, og_type="article",
                      scripts=("js/share.js", "js/feedback.js", "js/subscribe.js", "js/pwa.js"),
                      image_path=share_image_path(entry, root),
                      image_width=SHARE_IMAGE_WIDTH, image_height=SHARE_IMAGE_HEIGHT,
                      body_class="page-browse page-verse")


class _JsDataParser:
    """Tiny reader for the plain data literals in the discovery JS files.

    js/discovery-data.js and js/filter-studies.js build their data from
    string/number/array/object literals and a handful of helper calls
    (s, link, cat, one, pick, part). This parses exactly that subset -
    returning ("call", name, args) for helper calls - and raises on
    anything else, so a data edit the build cannot read fails loudly
    instead of silently producing wrong pages.
    """

    def __init__(self, text, pos=0):
        self.text = text
        self.pos = pos

    def _skip_space(self):
        text, end = self.text, len(self.text)
        while self.pos < end:
            if text[self.pos].isspace():
                self.pos += 1
            elif text.startswith("//", self.pos):
                newline = text.find("\n", self.pos)
                self.pos = end if newline == -1 else newline + 1
            elif text.startswith("/*", self.pos):
                close = text.find("*/", self.pos + 2)
                if close == -1:
                    raise ValueError("Unterminated JS comment in data source")
                self.pos = close + 2
            else:
                return

    def _peek(self):
        self._skip_space()
        if self.pos >= len(self.text):
            raise ValueError("Unexpected end of JS data source")
        return self.text[self.pos]

    def _expect(self, char):
        if self._peek() != char:
            raise ValueError(f"Expected {char!r} in JS data at offset {self.pos}")
        self.pos += 1

    def _string(self):
        quote = self.text[self.pos]
        self.pos += 1
        out = []
        while self.pos < len(self.text):
            ch = self.text[self.pos]
            if ch == quote:
                self.pos += 1
                return "".join(out)
            if ch == "\\":
                nxt = self.text[self.pos + 1]
                if nxt == "u":
                    out.append(chr(int(self.text[self.pos + 2:self.pos + 6], 16)))
                    self.pos += 6
                elif nxt == "n":
                    out.append("\n")
                    self.pos += 2
                elif nxt == "t":
                    out.append("\t")
                    self.pos += 2
                elif nxt == "r":
                    out.append("\r")
                    self.pos += 2
                else:
                    out.append(nxt)
                    self.pos += 2
            else:
                out.append(ch)
                self.pos += 1
        raise ValueError("Unterminated JS string in data source")

    def _number(self):
        match = re.match(r"-?\d+(?:\.\d+)?", self.text[self.pos:])
        if not match:
            raise ValueError(f"Invalid JS number at offset {self.pos}")
        self.pos += match.end()
        token = match.group(0)
        return float(token) if "." in token else int(token)

    def _ident(self):
        match = re.match(r"[A-Za-z_$][A-Za-z0-9_$]*", self.text[self.pos:])
        if not match:
            raise ValueError(f"Invalid JS identifier at offset {self.pos}")
        self.pos += match.end()
        return match.group(0)

    def parse(self):
        ch = self._peek()
        if ch in "\"'":
            return self._string()
        if ch == "[":
            self.pos += 1
            items = []
            if self._peek() == "]":
                self.pos += 1
                return items
            while True:
                items.append(self.parse())
                ch = self._peek()
                if ch == ",":
                    self.pos += 1
                    if self._peek() == "]":
                        self.pos += 1
                        return items
                    continue
                if ch == "]":
                    self.pos += 1
                    return items
                raise ValueError(f"Unexpected {ch!r} in JS array at offset {self.pos}")
        if ch == "{":
            self.pos += 1
            obj = {}
            if self._peek() == "}":
                self.pos += 1
                return obj
            while True:
                key = self._string() if self._peek() in "\"'" else self._ident()
                self._expect(":")
                obj[key] = self.parse()
                ch = self._peek()
                if ch == ",":
                    self.pos += 1
                    if self._peek() == "}":
                        self.pos += 1
                        return obj
                    continue
                if ch == "}":
                    self.pos += 1
                    return obj
                raise ValueError(f"Unexpected {ch!r} in JS object at offset {self.pos}")
        if ch.isdigit() or ch == "-":
            return self._number()
        name = self._ident()
        if name == "true":
            return True
        if name == "false":
            return False
        if name == "null":
            return None
        if self._peek() == "(":
            self.pos += 1
            args = []
            if self._peek() == ")":
                self.pos += 1
                return ("call", name, args)
            while True:
                args.append(self.parse())
                ch = self._peek()
                if ch == ",":
                    self.pos += 1
                    continue
                if ch == ")":
                    self.pos += 1
                    return ("call", name, args)
                raise ValueError(f"Unexpected {ch!r} in JS call at offset {self.pos}")
        return ("ident", name)


def _js_const(source, name):
    match = re.search(rf"const\s+{name}\s*=", source)
    if not match:
        raise ValueError(f"const {name} not found in JS data source")
    return _JsDataParser(source, match.end()).parse()


@lru_cache(maxsize=None)
def _discovery_links(root=ROOT):
    """(links, supplements_by_id) parsed from js/discovery-data.js.

    Each link is reduced to what the study ranking uses: its concept, the
    intention lists, its directness, and the catalog span it points at -
    for link() rows that span comes from the named supplement passage.
    """
    source = (root / "js/discovery-data.js").read_text(encoding="utf-8")
    supplements = {}
    for key, call in _js_const(source, "SUPPLEMENTS").items():
        kind, name, args = call
        if (kind, name) != ("call", "s") or len(args) != 6:
            raise ValueError(f"Unexpected supplement shape: {key}")
        entry_id, book, chapter, start, end, text = args
        supplements[key] = {"id": entry_id, "book": book, "chapter": chapter,
                            "verseStart": start, "verseEnd": end, "text": text}
    by_id = {entry["id"]: entry for entry in supplements.values()}
    links = []
    for call in _js_const(source, "LINKS"):
        kind, name, args = call
        if kind != "call":
            raise ValueError("Unexpected LINKS entry")
        if name == "cat":
            book, chapter, start, end, concept = args[0], args[1], args[2], args[3], args[4]
            directness, direct, related = args[7], args[8], args[9]
            supplement_id = None
        elif name == "link":
            key, concept = args[0], args[1]
            directness, direct, related = args[4], args[5], args[6]
            span = supplements[key]
            book, chapter = span["book"], span["chapter"]
            start, end = span["verseStart"], span["verseEnd"]
            supplement_id = span["id"]
        else:
            raise ValueError(f"Unexpected LINKS helper: {name}")
        links.append({"concept": concept, "direct": direct, "related": related,
                      "directness": directness, "book": book, "chapter": chapter,
                      "verseStart": start, "verseEnd": end, "supplementId": supplement_id})
    return tuple(links), by_id


@lru_cache(maxsize=None)
def _feeling_studies(root=ROOT):
    """Feeling studies from js/filter-studies.js, in declaration order.

    Mirrors GodsPromisesFilterStudies.forFilters(feeling, ""): a one()
    study gets a single direct part; a pick() study carries its explicit
    parts, including any book/chapter narrowing.
    """
    source = (root / "js/filter-studies.js").read_text(encoding="utf-8")
    studies = []
    for feeling, call in _js_const(source, "FEELINGS").items():
        kind, name, args = call
        if kind != "call":
            raise ValueError(f"Unexpected FEELINGS entry: {feeling}")
        heading, intro, concept, intention = args[:4]
        if name == "one":
            parts = [{"concept": concept, "intention": intention, "group": "direct"}]
        elif name == "pick":
            parts = []
            for part_call in args[4]:
                pkind, pname, pargs = part_call
                if (pkind, pname) != ("call", "part"):
                    raise ValueError(f"Unexpected study part in {feeling}")
                part = {"concept": pargs[0], "intention": pargs[1],
                        "group": pargs[2] if len(pargs) > 2 else "direct"}
                if len(pargs) > 3:
                    part["book"] = pargs[3]
                if len(pargs) > 4:
                    part["chapter"] = pargs[4]
                parts.append(part)
        else:
            raise ValueError(f"Unexpected FEELINGS helper: {name}")
        studies.append((feeling, {"heading": heading, "intro": intro, "concept": concept,
                                  "intention": intention, "parts": parts}))
    return tuple(studies)


# The discovery engine's study ranking (js/discovery.js studyResult),
# ported so the static feeling pages rank passages exactly as the
# homepage guide and the journeys do. tests/feeling-pages.test.js
# cross-checks the built pages against the real JS engine, so the two
# cannot drift apart quietly.
DISCOVERY_DIRECT_MIN = 72
DISCOVERY_RELATED_MIN = 46
DISCOVERY_RESULT_MAX = 24


def _round_tenth(value):
    # JS Math.round, for the positive scores the engine produces.
    return math.floor(value * 10 + 0.5) / 10


def _resolve_link(link, spans, supplements_by_id):
    """The catalog span a link points at (smallest overlapping span wins),
    else its supplement passage, else None - as discovery.js resolveLink."""
    best = None
    for span in spans:
        entry_id, book, chapter, start, end = span
        if book.lower() != link["book"].lower() or chapter != link["chapter"]:
            continue
        if end < link["verseStart"] or start > link["verseEnd"]:
            continue
        if best is None or end - start < best[4] - best[3]:
            best = span
    if best is not None:
        return {"id": best[0], "book": best[1], "chapter": best[2],
                "verseStart": best[3], "supplement": False}
    supplement = supplements_by_id.get(link["supplementId"])
    if supplement is None:
        return None
    return {"id": supplement["id"], "book": supplement["book"],
            "chapter": supplement["chapter"], "verseStart": supplement["verseStart"],
            "supplement": True}


def _rank_links(concept, intention, spans, links, supplements_by_id):
    ranked, positions = [], {}
    for link in links:
        if link["concept"] != concept:
            continue
        resolved = _resolve_link(link, spans, supplements_by_id)
        if resolved is None:
            continue
        if intention in link["direct"]:
            factor = 1.0
        elif intention in link["related"]:
            factor = 0.64
        else:
            factor = 0.22
        # studyResult ranks with an empty query text, so scoreLink's alias
        # bonus (+28 for an alias found in the text) can never apply.
        row = {**resolved, "score": _round_tenth(link["directness"] * factor)}
        if row["id"] in positions:
            if row["score"] > ranked[positions[row["id"]]]["score"]:
                ranked[positions[row["id"]]] = row
            continue
        positions[row["id"]] = len(ranked)
        ranked.append(row)
    ranked.sort(key=lambda row: (-row["score"], -row["verseStart"]))
    return ranked


def _study_rows(study, spans, links, supplements_by_id):
    """discovery.js studyResult: direct rows, then related rows, each in
    engine order, capped at DISCOVERY_RESULT_MAX rows in total."""
    direct, related, seen = [], [], set()
    for part in study["parts"]:
        for row in _rank_links(part["concept"], part["intention"], spans, links, supplements_by_id):
            if row["id"] in seen or row["score"] < DISCOVERY_RELATED_MIN:
                continue
            if part.get("book") and row["book"] != part["book"]:
                continue
            if part.get("chapter") and row["chapter"] != part["chapter"]:
                continue
            seen.add(row["id"])
            if part["group"] == "related" or row["score"] < DISCOVERY_DIRECT_MIN:
                related.append(row)
            else:
                direct.append(row)
    order = lambda row: (-row["score"], -row["verseStart"])  # noqa: E731 - JS sort is stable, like sorted
    direct.sort(key=order)
    related.sort(key=order)
    while len(direct) + len(related) > DISCOVERY_RESULT_MAX:
        if related:
            related.pop()
        else:
            direct.pop()
    return direct + related


@lru_cache(maxsize=None)
def _feeling_rankings(root, fingerprint):
    links, supplements_by_id = _discovery_links(root)
    rankings = []
    for feeling, study in _feeling_studies(root):
        rows = _study_rows(study, fingerprint, links, supplements_by_id)
        rankings.append({
            "feeling": feeling,
            "study": study,
            "ranked_ids": tuple(row["id"] for row in rows),
            "catalog_ids": tuple(row["id"] for row in rows if not row["supplement"]),
        })
    return tuple(rankings)


# Page introductions, one per feeling study, written for these pages in
# the site's voice and grounded in each study's own intro (what the
# passages do and do not promise). A feeling whose study one day ranks
# enough passages but has no intro here fails the build rather than
# shipping a page with filler text.
FEELING_INTROS = {
    "weary": "Tiredness that sleep does not fix is its own kind of heavy. These promises speak to it plainly: Jesus invites the weary to come to him, and Isaiah promises renewed strength to those who wait on the Lord. They do not pretend the work will vanish — they promise rest for the soul and strength to keep going.",
    "anxious": "Anxiety often arrives as a loop of what-ifs that will not settle. These passages answer it the way Scripture does: bring the worry to God in prayer, and receive his peace and his care in return. They do not promise the feared thing will never happen, and they do not shame you for fearing it.",
    "afraid": "Fear usually wants a forecast — a guarantee that the danger will pass you by. Scripture gives something else instead: God's presence, named again and again in the words “do not fear.” These promises do not claim every threat will miss you; they say you will not face it alone.",
    "angry": "A hot temper moves fast, and regret usually moves in right behind it. These passages slow the moment down: be quick to hear, slow to speak, and slow to anger. They are instructions, not a promise that the other person will change — but they are a steadier way through.",
    "lonely": "Loneliness is not only an empty room; it is the feeling that no one sees you in it. These promises answer with presence — God's promise not to forsake his people, spoken first to Israel and held out still. They do not schedule the arrival of a friend, but they say you are not unseen.",
    "sad": "Sadness is not a faith problem, and these passages never treat it as one. They sit with sorrow instead: God is near the brokenhearted, he comforts his people in affliction, and one day mourning itself will end. They do not tell you to stop grieving — they keep you company while you do.",
    "guilty": "Guilt tells you to repair your record before you come to God. These passages reverse the order: come by confession first, and find him faithful to forgive and to cleanse. They do not promise that every consequence disappears — they promise mercy is not earned by repair.",
    "hopeless": "When you cannot see a way forward, being told to cheer up is no help at all. These passages do not offer that. They promise God's nearness in the dark, that he works for good according to his purpose, and — further ahead — a day when mourning itself ends.",
    "happy": "Joy is worth noticing while it is here. These passages rejoice in the Lord and give thanks for what he has done — one of them was written from a prison cell. They are not a demand to feel cheerful about pain, only an invitation to name the good out loud.",
    "grateful": "Gratitude is a practice before it is a feeling. These passages call for thanks in every circumstance and remember concrete kindness: forgiveness, healing, and steadfast love. They are not reserved for the easy days; they were written for the others.",
    "peaceful": "Peace is worth pausing over, not only wishing for. These passages describe the peace Jesus gives and the mind God keeps in peace when it trusts him — peace in the middle of trouble, not only after it has passed. Read them slowly, and keep them for the days when peace feels far away.",
    "hopeful": "Hope is easier to talk about than to hold. These passages rest it where Scripture rests it: on God's purpose and on what he has promised, including a future where mourning is finished. They are not optimism that every plan will succeed — they are confidence in someone.",
    "loved": "Feeling unloved and being unloved are two different things, and the first can lie about the second. These passages describe love as being held: God does not forsake his people, and his commitment does not depend on the day's feelings. They cannot promise you will always feel wanted by people — they say Someone has not let go.",
    "confused": "Not knowing what to do can feel like being lost in familiar country. These passages answer with a direction rather than a map: trust the Lord instead of your own understanding, and ask him for the wisdom he gives generously. They promise guidance — not the decision already made.",
    "bitter": "Bitterness grows quietly, usually where a real hurt was never answered. These passages name it honestly, alongside anger, as something to put down — and point to kindness and forgiveness patterned on God's own. They do not say the hurt did not matter, or that trust returns in the same moment.",
    "jealous": "Jealousy measures your life against someone else's and always finds it short. These passages redirect the heart: contentment is called great gain, and hope is moved from uncertain riches to God who provides. They do not promise you what you envy — they loosen its grip.",
}

FEELING_MIN_PROMISES = 5  # the journeys threshold: never pad a thin study
FEELING_PAGE_SIZE = 12
JOURNEY_MIN_STEPS = 5
JOURNEY_MAX_STEPS = 7


def feeling_pages(records, root=ROOT):
    """Page data for every feeling whose study ranks enough catalog
    promises. Supplement passages (curated for search but with no catalog
    page of their own) keep their place in the ranking order but cannot
    be cards here, so the threshold counts catalog promises only.
    Feelings below it are skipped, not padded - the same honesty rule
    the journeys use."""
    fingerprint = tuple((entry["id"], entry["book"], entry["chapter"],
                         entry["verseStart"], entry["verseEnd"]) for entry in records)
    by_id = {entry["id"]: entry for entry in records}
    pages = []
    for ranking in _feeling_rankings(root, fingerprint):
        entries = [by_id[entry_id] for entry_id in ranking["catalog_ids"] if entry_id in by_id]
        if len(entries) < FEELING_MIN_PROMISES:
            continue
        feeling = ranking["feeling"]
        if feeling not in FEELING_INTROS:
            raise ValueError(f"Missing feeling page intro: {feeling}")
        ranked = len(ranking["ranked_ids"])
        pages.append({
            "feeling": feeling,
            "study": ranking["study"],
            "intro": FEELING_INTROS[feeling],
            "entries": entries[:FEELING_PAGE_SIZE],
            "catalog_ids": ranking["catalog_ids"],
            "journey_steps": min(JOURNEY_MAX_STEPS, ranked) if ranked >= JOURNEY_MIN_STEPS else 0,
        })
    for page in pages:
        page["related"] = _related_feelings(page, pages)
    return pages


def _related_feelings(page, pages):
    """Nearest other feeling pages: the ones whose studies rank the most
    of the same passages. Ties break by feeling name, so the choice is
    deterministic."""
    mine = set(page["catalog_ids"])
    scored = sorted((-len(mine & set(other["catalog_ids"])), other["feeling"])
                    for other in pages if other is not page)
    return [feeling for _, feeling in scored[:4]]


def feeling_path(feeling):
    return f"/feelings/{slug(feeling)}.html"


def feeling_journey_id(feeling):
    """The homepage journey id for a feeling, or None.

    js/journeys.js buildJourneys names every feeling journey
    "feeling-<feeling>", and the homepage opens it directly for a
    ?journey=<id> link. The id is derived only when the feeling name is
    a plain slug token, so a future study key that cannot form the id
    safely falls back to the plain journeys anchor instead of emitting
    a deep link that opens nothing. Whether a journey exists at all is
    page["journey_steps"] — the same ranked count the JS builder
    thresholds on, cross-checked by tests/feeling-pages.test.js.
    """
    if feeling and re.fullmatch(r"[a-z]+(?:-[a-z]+)*", feeling):
        return f"feeling-{feeling}"
    return None


def feeling_journey_href(feeling):
    """Where a feeling page's "Walk it as a journey" link points: the
    homepage with that feeling's journey already open, or the plain
    journeys anchor when no journey id can be derived safely."""
    journey_id = feeling_journey_id(feeling)
    if journey_id is None:
        return "/#journeys"
    return f"/?journey={journey_id}#journeys"


def feeling_title(feeling, count):
    return f"Bible Verses for When You Feel {feeling.capitalize()} — {count} Promises | {NAME}"


def feeling_description(feeling, entries):
    """'{N} Bible promises for when you feel {feeling}: {first references}. …'

    References shrink from 2 to 1 before the invitation tail is ever cut,
    the same rule listing_description follows, so the sentence stays whole
    inside the meta description limit.
    """
    lead = f"{len(entries)} Bible promises for when you feel {feeling}: "
    tail = (" Read each verse with a short explanation — and get one promise "
            "in your inbox every morning.")
    for take in (2, 1):
        refs = ", ".join(entry["reference"] for entry in entries[:take])
        description = f"{lead}{refs}.{tail}"
        if len(description) <= META_DESCRIPTION_LIMIT:
            return description
    return meta_description(f"{lead}{entries[0]['reference']}.{tail}")


def feeling_page(page, root=ROOT):
    feeling = page["feeling"]
    entries = page["entries"]
    title = feeling_title(feeling, len(entries))
    description = feeling_description(feeling, entries)
    cards = "\n      ".join(f'''<article class="catalog-verse feeling-verse">
        <blockquote class="card-text">{html(entry['text'])}</blockquote>
        <p class="verse-ref"><a href="{verse_path(entry)}">{html(entry['reference'])}</a> <span class="verse-ref-version">· World English Bible (WEB)</span></p>
        <p class="card-explain-text">{html(entry['explanation'])}</p>
      </article>''' for entry in entries)
    journey = ""
    if page["journey_steps"]:
        journey = f'''<section class="feeling-journey" aria-labelledby="feeling-journey-heading">
        <h2 id="feeling-journey-heading">Walk it as a journey</h2>
        <p>The homepage carries a <a href="{feeling_journey_href(feeling)}">“When you feel {html(feeling)}” journey</a>: {page['journey_steps']} of these promises in order, one step at a time, with your place kept on this device.</p>
      </section>
      '''
    related = "\n        ".join(
        f'<li><a href="{feeling_path(other)}">When you feel {html(other)}</a></li>'
        for other in page["related"])
    content = f'''<p class="catalog-crumb"><a href="/browse/">All books and topics</a> / <a href="/browse/#feelings-heading">How are you feeling?</a></p>
      <p class="feeling-intro">{html(page['intro'])}</p>
      <section class="feeling-verses" aria-label="Promises for when you feel {html(feeling)}">
      {cards}
      </section>
      {journey}{VERSE_SIGNUP_BLOCK}<nav class="feeling-related" aria-label="Other feelings">
        <h2>Other feelings</h2>
        <ul class="catalog-directory">{related}</ul>
      </nav>'''
    return page_shell(title, description, feeling_path(feeling),
                      f"Bible verses for when you feel {feeling}", content, root,
                      scripts=("js/subscribe.js",), body_class="page-browse page-feeling")


def listing_page(kind, value, entries, page, root=ROOT):
    count = len(entries)
    pages = (count + PAGE_SIZE - 1) // PAGE_SIZE
    label = value if kind == "books" else value.replace("-", " ")
    heading = f"Bible promises in {label}" if kind == "books" else f"Bible promises: {label}"
    suffix = "" if page == 1 else f" — Page {page}"
    title = listing_title(kind, value, count, page)
    description = listing_description(kind, value, entries, page)
    start = (page - 1) * PAGE_SIZE
    items = "\n".join(f'<li><a href="{verse_path(e)}">{html(e["reference"])}</a></li>'
                       for e in entries[start:start + PAGE_SIZE])
    pagination = []
    for n in range(1, pages + 1):
        pagination.append(f'<span aria-current="page">{n}</span>' if n == page else
                          f'<a href="{html(listing_path(kind, value, n))}" aria-label="Page {n}">{n}</a>')
    content = f'''<p><a href="/browse/">All books and topics</a></p>
      <p>{count} passages · World English Bible · Page {page} of {pages}</p>
      <ol class="catalog-list" start="{start + 1}">{items}</ol>
      <nav class="catalog-pagination" aria-label="Pagination">{' '.join(pagination)}</nav>'''
    return page_shell(title, description, listing_path(kind, value, page), heading + suffix, content, root)


def directory_page(records, books, topics, root=ROOT, feelings=()):
    sections = []
    for kind, label, groups in (("books", "Books of the Bible", books), ("topics", "Topics", topics)):
        # Books retain the source catalog's canonical order; topics are alphabetical.
        values = groups if kind == "books" else sorted(groups)
        items = "\n".join(f'<li><a href="{html(listing_path(kind, value))}">{html(value.replace("-", " "))}</a> ({len(groups[value])})</li>'
                           for value in values)
        sections.append(f'<section aria-labelledby="{kind}-heading"><h2 id="{kind}-heading">{label}</h2><ul class="catalog-directory">{items}</ul></section>')
    if feelings:
        items = "\n".join(f'<li><a href="{html(feeling_path(value))}">When you feel {html(value)}</a> ({count})</li>'
                          for value, count in feelings)
        sections.append(f'<section aria-labelledby="feelings-heading"><h2 id="feelings-heading">How are you feeling?</h2><ul class="catalog-directory">{items}</ul></section>')
    content = f'''<p>Explore {len(records)} curated Bible promise passages from {len(books)} books in the World English Bible (WEB). Each passage has a short explanation. Browse by book or topic, or <a href="/">search by feeling, theme or keyword</a>.</p>
      {''.join(sections)}'''
    return page_shell(f"Browse Bible Promises by Book and Topic | {NAME}",
                      f"Browse {len(records)} Bible promise passages across {len(books)} books and {len(topics)} topics. Read World English Bible (WEB) Scripture with short explanations.",
                      "/browse/", "Browse Bible promises", content, root)


def write_path(output, path, text):
    relative = (path + "index.html") if path.endswith("/") else path
    destination = output / relative.lstrip("/")
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_text(text, encoding="utf-8")


def public_paths(records, books, topics, root=ROOT):
    paths = ["/" if name == "index.html" else "/" + name
             for name in SOURCE_PAGES if name not in PRIVATE_PAGES]
    paths.append("/browse/")
    for kind, groups in (("books", books), ("topics", topics)):
        for value, entries in groups.items():
            paths.extend(listing_path(kind, value, n)
                         for n in range(1, (len(entries) + PAGE_SIZE - 1) // PAGE_SIZE + 1))
    paths.extend(verse_path(entry) for entry in records)
    paths.extend(feeling_path(page["feeling"]) for page in feeling_pages(records, root))
    if len(paths) != len(set(paths)):
        raise ValueError("Duplicate public URL")
    return paths


def sitemap(paths):
    namespace = "http://www.sitemaps.org/schemas/sitemap/0.9"
    ET.register_namespace("", namespace)
    root = ET.Element(f"{{{namespace}}}urlset")
    for path in paths:
        element = ET.SubElement(root, f"{{{namespace}}}url")
        ET.SubElement(element, f"{{{namespace}}}loc").text = canonical(path)
    # Deliberately no made-up lastmod, priority or changefreq values.
    return '<?xml version="1.0" encoding="utf-8"?>\n' + ET.tostring(root, encoding="unicode") + "\n"


def migration_stub(path):
    target = canonical(path)
    robots = '<meta name="robots" content="noindex, follow" />' if path.lstrip("/") in PRIVATE_PAGES else ""
    return f'''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>{NAME} has moved</title>
{robots}
<link rel="canonical" href="{html(target)}" />
<meta http-equiv="refresh" content="0; url={html(target)}" />
</head><body><h1>{NAME} has moved</h1>
<p>Continue at <a href="{html(target)}">{html(target)}</a>.</p>
</body></html>
'''


def js_string(value):
    return json.dumps(value, ensure_ascii=True)


def write_supabase_public(output):
    """Bake the public Supabase URL and anon/publishable key into the static build.

    SUPABASE_ANON_KEY is preferred. SUPABASE_PUBLISHABLE_KEY is the fallback name.
    SUPABASE_SERVICE_ROLE_KEY is intentionally unread.
    """
    url = os.environ.get("SUPABASE_URL", "").strip().rstrip("/") or PUBLIC_SUPABASE_URL
    if not re.fullmatch(r"https://[^\s/]+", url):
        raise ValueError("SUPABASE_URL must be an https origin with no path")
    if "service_role" in url or "sb_secret" in url:
        raise ValueError("SUPABASE_URL is not a public origin")
    key = os.environ.get("SUPABASE_ANON_KEY", "").strip() or os.environ.get("SUPABASE_PUBLISHABLE_KEY", "").strip()
    if re.search(r"service_role|sb_secret_", key, re.I):
        raise ValueError("Refusing to embed a service-role or secret key in the public Supabase config")
    if not key:
        print("warning: SUPABASE_ANON_KEY is empty; sign-in will be unavailable in this build", file=sys.stderr)
    text = (
        "/* Generated by scripts/build_site.py. Public Supabase values only. */\n"
        "(function (global) {\n"
        '  "use strict";\n'
        "  var cfg = global.GodsPromisesConfig || (global.GodsPromisesConfig = {});\n"
        f"  cfg.supabaseUrl = {js_string(url)};\n"
        f"  cfg.supabaseAnonKey = {js_string(key)};\n"
        "})(typeof window !== \"undefined\" ? window : globalThis);\n"
    )
    destination = output / "js" / "supabase-public.js"
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_text(text, encoding="utf-8")


def copy_supabase_library(output, root):
    """Copy the official @supabase/supabase-js browser build into dist.

    A temporary build root used by tests may not contain node_modules. The copy
    installed next to this script is the same official package.
    """
    relative = Path("node_modules") / "@supabase" / "supabase-js" / "dist" / "umd" / "supabase.js"
    source = next((candidate for candidate in (root / relative, Path(__file__).resolve().parents[1] / relative)
                   if candidate.is_file()), None)
    destination = output / "js" / "vendor" / "supabase.js"
    destination.parent.mkdir(parents=True, exist_ok=True)
    if source is None:
        raise ValueError(
            "Missing node_modules/@supabase/supabase-js/dist/umd/supabase.js. Run npm ci before the production build."
        )
    shutil.copy2(source, destination)


def copy_email_wordmark(output, root):
    """Publish the Auth email wordmark at /email/hpd-wordmark.png.

    It is a static file, not a page, so public_paths() and the sitemap omit it.
    """
    source = root / "email" / "hpd-wordmark.png"
    if not source.is_file():
        raise ValueError("Missing email/hpd-wordmark.png")
    destination = output / "email" / "hpd-wordmark.png"
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(source, destination)


def prepare_output(output, root):
    # Only replace this build's two named disposable artifact directories.
    allowed = {root / "dist", root / "pages-dist"}
    if output not in allowed:
        raise ValueError("Output must be dist (production) or pages-dist (migration) inside the source root")
    if output.is_symlink():
        raise ValueError("Refusing symlinked build output")
    if output.exists():
        shutil.rmtree(output)
    output.mkdir()


def build(target="production", root=ROOT):
    catalog, records = load_records(root)
    books, topics = groups_for(records)
    paths = public_paths(records, books, topics, root)
    feelings = feeling_pages(records, root)
    output = root / ("dist" if target == "production" else "pages-dist")
    prepare_output(output, root)
    if target == "production":
        for name in SOURCE_PAGES:
            (output / name).write_text(source_page(name, root), encoding="utf-8")
        for name in ("styles.css", "browse.css", "verse-pages.css", "app.js", "og-image.png", "sw.js", "manifest.webmanifest"):
            shutil.copy2(root / name, output / name)
        shutil.copytree(root / "icons", output / "icons")
        copy_email_wordmark(output, root)
        shutil.copytree(root / "js", output / "js")
        write_supabase_public(output)
        copy_supabase_library(output, root)
        (output / "data").mkdir()
        shutil.copy2(root / "data/explanations.json", output / "data/explanations.json")
        # Keep the live homepage and static pages on the same current WEB content.
        catalog["promises"] = [{k: v for k, v in entry.items() if k != "explanation"} for entry in records]
        catalog["coverageNotes"]["total"] = len(records)
        payload = json.dumps(catalog, ensure_ascii=False, indent=2)
        (output / "promises.json").write_text(payload + "\n", encoding="utf-8")
        (output / "promises-data.js").write_text("/* Built from the current catalog and WEB source. */\nwindow.GODS_PROMISES_DATA = " + payload + ";\n", encoding="utf-8")
        write_path(output, "/browse/", directory_page(records, books, topics, root,
                                                      feelings=[(page["feeling"], len(page["entries"])) for page in feelings]))
        for kind, groups in (("books", books), ("topics", topics)):
            for value, entries in groups.items():
                for page in range(1, (len(entries) + PAGE_SIZE - 1) // PAGE_SIZE + 1):
                    write_path(output, listing_path(kind, value, page), listing_page(kind, value, entries, page, root))
        for entry in records:
            write_path(output, verse_path(entry), verse_page(entry, books, root))
        for page in feelings:
            write_path(output, feeling_path(page["feeling"]), feeling_page(page, root))
        (output / "sitemap.xml").write_text(sitemap(paths), encoding="utf-8")
        (output / "robots.txt").write_text(f"User-agent: *\nAllow: /\n\nSitemap: {ORIGIN}/sitemap.xml\n", encoding="utf-8")
    elif target == "migration":
        for path in paths + ["/" + name for name in sorted(PRIVATE_PAGES)]:
            write_path(output, path, migration_stub(path))
        # Root index.html handles both /gods-promises/ and /gods-promises/index.html.
        # Unknown old URLs have no known corresponding production content; show a fallback, do not invent a redirect.
        (output / "404.html").write_text(f'''<!DOCTYPE html><html lang="en"><head><meta charset="utf-8" />
<meta name="robots" content="noindex, follow" /><title>Page not found — {NAME}</title></head>
<body><h1>This page is not available</h1><p>His Promise Daily has moved. <a href="{ORIGIN}/">Visit the new site</a> or <a href="{ORIGIN}/browse/">browse Bible promises</a>.</p></body></html>\n''', encoding="utf-8")
        (output / ".nojekyll").touch()
    else:
        raise ValueError(f"Unknown target: {target}")
    summary = {"target": target, "verses": len(records), "books": len(books), "topics": len(topics),
               "feeling_pages": len(feelings), "public_urls": len(paths), "output": str(output)}
    print(json.dumps(summary, indent=2))
    return summary


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--target", choices=("production", "migration"), default="production")
    build(parser.parse_args().target)
