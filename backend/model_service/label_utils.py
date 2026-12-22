"""Utilities for parsing BirdNET label files and species lookups.

These are kept free of ML dependencies so they can be imported
by both the model service and the API server.
"""

import csv
import logging
import os
import sys


def _native_lock():
    """A real OS lock, immune to gevent monkey-patching.

    These label caches are filled both from API request greenlets and from
    the API's DB-lane native worker thread (localization inside cache
    builders); gevent's patched Lock loses waiter wakeups across that
    boundary — see core/native_lock.py for the full story. Inlined as a
    copy of core/native_lock.py rather than imported: backend/Dockerfile's
    asset-validation stage copies only this module plus the *_assets
    modules (no core/) before running ``python -m
    model_service.geomodel_assets``, so a core import passes every test
    but breaks the image build. Keep the two copies in sync — the sentinel
    test test_patched_lock_still_exhibits_the_gevent_bug signals when the
    workaround itself is due for a revisit.
    """
    try:
        from gevent import monkey
        return monkey.get_original('_thread', 'allocate_lock')()
    except ImportError:
        import threading
        return threading.Lock()  # native-fallback: no gevent to patch it

logger = logging.getLogger(__name__)

_SPECIES_TABLE_PATH = os.path.join(
    os.path.dirname(__file__), 'models', 'species_table.csv'
)

# Columnar species store, populated by _ensure_loaded().
# Storing as parallel arrays keyed by row index keeps per-row dict overhead
# and duplicate-string allocations off the heap.
_sci_to_idx: dict[str, int] | None = None
_sci_names: list[str] | None = None
_common_to_idx: dict[str, int] | None = None
_common_names: list[str] | None = None
_synonym_to_idx: dict[str, int] | None = None
# scientific_name -> every scientific_name denoting the same species, for those
# the bundled models have named differently (e.g. "Little Ringed Plover" =
# Charadrius dubius + Thinornis dubius). Detections can be stored under either
# key, so species-keyed reads must match them all. Built from the table's
# renamed_to column, which points each older name at the current one; names
# without an entry resolve to themselves.
_sci_to_group: dict[str, tuple[str, ...]] | None = None
# casefolded English names that bundled models have used for different species
_shared_names: set[str] | None = None
_in_v2: list[bool] | None = None
_in_v3: list[bool] | None = None
_loading_lock = _native_lock()

# Per-language label arrays, loaded on first request for that language.
_lang_columns: dict[str, list[str]] = {}
_lang_lock = _native_lock()


def _ensure_loaded() -> None:
    """Load species metadata + index on first access (thread-safe).

    Reads the canonical columns plus ``label_en``, ``label_en_uk`` and
    ``former_name`` (the English name an earlier bundled V3 model used) to
    build a case-folded English-synonym index. Other ``label_*`` translation columns
    are loaded lazily by :func:`_ensure_language_loaded` on first request.

    The CSV parse and its log lines run OUTSIDE _loading_lock: nothing that
    can log or block may run under a native lock (see _native_lock). Racing
    cold-start callers may parse twice; the loser is discarded at publish.
    """
    global _sci_to_idx, _sci_names, _common_to_idx, _common_names
    global _synonym_to_idx, _sci_to_group, _shared_names, _in_v2, _in_v3
    if _sci_to_idx is not None:
        return

    sci_to_idx: dict[str, int] = {}
    sci_names: list[str] = []
    common_to_idx: dict[str, int] = {}
    common_names: list[str] = []
    # current sci name -> [sci name, ...] of every row it covers, in row order
    names_by_current: dict[str, list[str]] = {}
    # casefold(name a model has stored detections under) -> current sci name
    name_owner: dict[str, str] = {}
    shared_names: set[str] = set()
    in_v2: list[bool] = []
    in_v3: list[bool] = []
    # Collected during the row loop and merged afterwards so that
    # canonical common_names always shadow label_en / label_en_uk aliases
    # — without this, an earlier row's UK alias (e.g. Aegypius monachus
    # label_en_uk = "Black Vulture") would mis-route the canonical
    # "Black Vulture" (Coragyps atratus) by virtue of CSV row order.
    canonical_synonyms: dict[str, int] = {}
    alias_synonyms: dict[str, int] = {}

    try:
        with open(_SPECIES_TABLE_PATH, encoding='utf-8') as f:
            reader = csv.DictReader(f, delimiter=';')
            for idx, row in enumerate(reader):
                sci = sys.intern(row['sci_name'])
                sci_to_idx[sci] = idx
                sci_names.append(sci)
                common = sys.intern(row.get('common_name', ''))
                common_names.append(common)
                if common:
                    common_to_idx[common] = idx
                    # Canonical wins on collision: overwrite, not setdefault.
                    # Two rows sharing a canonical common_name would still
                    # collide here, but that's an authoritative ambiguity in
                    # the species table itself.
                    canonical_synonyms[common.casefold()] = idx
                current = row.get('renamed_to') or sci
                names_by_current.setdefault(current, []).append(sci)
                v2_name = row.get('label_en') if row.get('in_v2') == 'True' else ''
                for name in (common, v2_name, row.get('former_name')):
                    if name and name_owner.setdefault(name.casefold(), current) != current:
                        shared_names.add(name.casefold())
                for col in ('label_en', 'label_en_uk', 'former_name'):
                    val = (row.get(col) or '').strip()
                    if val:
                        # Aliases use setdefault — first occurrence wins
                        # when nothing canonical claims the same key.
                        alias_synonyms.setdefault(val.casefold(), idx)
                in_v2.append(row.get('in_v2') == 'True')
                in_v3.append(row.get('in_v3') == 'True')

        # Merge: aliases first, then canonical so canonical always wins.
        synonym_to_idx: dict[str, int] = {**alias_synonyms, **canonical_synonyms}
        sci_to_group = {
            sci: tuple(names)
            for names in names_by_current.values() if len(names) > 1
            for sci in names
        }
        logger.info(
            "Loaded species table",
            extra={
                'species_count': len(sci_to_idx),
                'synonym_count': len(synonym_to_idx),
                'ambiguous_species_count': len(sci_to_group),
            },
        )
    except Exception:
        logger.exception("Failed to load species table from %s", _SPECIES_TABLE_PATH)
        synonym_to_idx = {}
        sci_to_group = {}
        shared_names = set()

    with _loading_lock:
        if _sci_to_idx is not None:
            return  # another thread published while we parsed
        _common_to_idx = common_to_idx
        _common_names = common_names
        _synonym_to_idx = synonym_to_idx
        _sci_to_group = sci_to_group
        _shared_names = shared_names
        _in_v2 = in_v2
        _in_v3 = in_v3
        _sci_names = sci_names
        _sci_to_idx = sci_to_idx


def _ensure_language_loaded(language: str) -> list[str] | None:
    """Load a single language column on demand.

    Returns the column array (idx -> translated name), or None if loading
    failed. The CSV is reread once per language; the OS page cache makes
    the second pass effectively free.

    The parse and its log lines run outside _lang_lock (nothing that can
    log or block may run under a native lock — see _native_lock); a racing
    duplicate parse defers to whichever column published first.
    """
    column = _lang_columns.get(language)
    if column is not None:
        return column

    col_name = f'label_{language}'
    values: list[str] = []
    try:
        with open(_SPECIES_TABLE_PATH, encoding='utf-8') as f:
            reader = csv.DictReader(f, delimiter=';')
            if col_name not in (reader.fieldnames or ()):
                logger.warning(
                    "Requested language column missing",
                    extra={'language': language, 'column': col_name},
                )
                return None
            for row in reader:
                values.append(sys.intern(row.get(col_name, '')))
        logger.info(
            "Loaded species language column",
            extra={'language': language, 'species_count': len(values)},
        )
    except Exception:
        logger.exception(
            "Failed to load language column %s from %s",
            col_name,
            _SPECIES_TABLE_PATH,
        )
        return None

    with _lang_lock:
        return _lang_columns.setdefault(language, values)


def clear_species_cache() -> None:
    """Reset the loaded species table. Used by tests."""
    global _sci_to_idx, _sci_names, _common_to_idx, _common_names
    global _synonym_to_idx, _sci_to_group, _shared_names, _in_v2, _in_v3
    _sci_to_idx = None
    _sci_names = None
    _common_to_idx = None
    _common_names = None
    _synonym_to_idx = None
    _sci_to_group = None
    _shared_names = None
    _in_v2 = None
    _in_v3 = None
    _lang_columns.clear()


def _localized_at(idx: int | None, language: str) -> str | None:
    """Resolve the translation for a row index in a given language."""
    if idx is None:
        return None
    column = _ensure_language_loaded(language)
    if column is None:
        return None
    return column[idx] or None


def get_localized_name(sci_name: str, language: str) -> str | None:
    """Look up localized common name for a species.

    Returns None if species or language translation not found.
    """
    _ensure_loaded()
    return _localized_at(_sci_to_idx.get(sci_name), language)


def get_localized_name_from_english(common_name: str, language: str) -> str | None:
    """Look up localized name given an English common name.

    Returns None if species or translation not found.
    """
    _ensure_loaded()
    return _localized_at(_common_to_idx.get(common_name), language)


def resolve_to_scientific_name(name: str | None) -> str | None:
    """Resolve an English bird name to its canonical scientific name.

    Accepts any English variant carried by the species table: the canonical
    ``common_name`` (built from V3.0), the V2.4 English label (``label_en``),
    the UK English variant (``label_en_uk``) or a ``former_name``. Matching is
    case-insensitive and trims surrounding whitespace.

    Used at API ingress so a route param like ``/api/bird/Eurasian Blackbird``
    can be served by querying the DB on the stable ``Turdus merula`` key.
    Returns None for unknown names — callers should fall back to filtering by
    common_name to preserve access to legacy or migrated rows.
    """
    if not name:
        return None
    _ensure_loaded()
    idx = _synonym_to_idx.get(name.strip().casefold())
    return _sci_names[idx] if idx is not None else None


def resolve_to_scientific_names(name: str | None) -> list[str]:
    """Resolve an English bird name to *every* scientific name denoting it.

    Like :func:`resolve_to_scientific_name`, but for a renamed species (e.g.
    "Little Ringed Plover" = ``Charadrius dubius`` + ``Thinornis dubius``) it
    returns every name, not just the singular resolver's winner.
    Detections can be stored under either key — whichever the model emitted at
    the time — so species-keyed reads must match them all or the detail page
    blanks out on history the station really recorded.

    Siblings come from the table's ``renamed_to`` column, not from shared names,
    so an English name two different birds share (e.g. "Black Vulture") does not
    merge them.

    The resolved winner (matching the singular resolver) is returned first for
    a stable representative; any siblings follow in CSV order. Returns an empty
    list for unknown names — callers fall back to filtering by common_name.
    """
    if not name:
        return []
    _ensure_loaded()
    idx = _synonym_to_idx.get(name.strip().casefold())
    if idx is None:
        return []
    primary = _sci_names[idx]
    siblings = _sci_to_group.get(primary)
    if not siblings:
        return [primary]
    return [primary] + [s for s in siblings if s != primary]


def is_shared_name(name: str) -> bool:
    """Whether bundled models have used this English name for different species,
    e.g. "Gulf Coast Toad": Incilius valliceps in V2.4, I. nebulifer in V3.0."""
    _ensure_loaded()
    return name.strip().casefold() in _shared_names


def expand_taxon_groups(sci_names) -> frozenset[str]:
    """Every name denoting any of ``sci_names``, for matching a user's species
    list against whichever name the active model uses. Empty in, empty out,
    without loading the species table."""
    return frozenset(alias for name in sci_names or () for alias in same_taxon_group(name))


def same_taxon_group(sci_name: str | None) -> tuple[str, ...]:
    """Every scientific name denoting the same species as ``sci_name``.

    The full set for a renamed species. Any other name, listed or not, comes
    back as a 1-tuple of itself, so callers can group unconditionally
    without special-casing legacy or migrated rows. Both members of a group
    return the identical tuple, making ``group[0]`` a stable merge key.
    """
    if not sci_name:
        return ()
    _ensure_loaded()
    return _sci_to_group.get(sci_name) or (sci_name,)


def get_species_list(model_type: str) -> list[dict]:
    """Return species for a given model type.

    Returns list of dicts with 'scientific_name' and 'common_name' keys,
    sorted by common name. Renamed species also carry 'other_names', the
    scientific names a saved list or older detections may use for them.
    """
    from config.constants import ModelType

    _ensure_loaded()
    flags = _in_v3 if model_type == ModelType.BIRDNET_V3.value else _in_v2

    species = []
    for sci, idx in _sci_to_idx.items():
        if flags[idx]:
            entry = {'scientific_name': sci, 'common_name': _common_names[idx]}
            if sci in _sci_to_group:
                entry['other_names'] = [n for n in _sci_to_group[sci] if n != sci]
            species.append(entry)
    species.sort(key=lambda s: s['common_name'])
    return species


# ---------------------------------------------------------------------------
# Species label helpers (shared across model service modules)
# ---------------------------------------------------------------------------

def get_scientific_name(label: str) -> str:
    """Extract scientific name from a full species label.

    Args:
        label: Full species label (e.g., "Turdus migratorius_American Robin")

    Returns:
        Scientific name (e.g., "Turdus migratorius")
    """
    parts = label.split('_', 1)
    return parts[0] if len(parts) == 2 else label


def get_common_name(label: str) -> str:
    """Extract common name from a full species label."""
    parts = label.split('_', 1)
    return parts[1] if len(parts) == 2 else label


# First words of a scientific name that mean a person, not a species. V2.4
# labels human sounds "Human vocal", "Human non-vocal" and "Human whistle";
# V3.0 has "Homo sapiens" (Human).
_HUMAN_GENERA = frozenset({'homo', 'human'})


def is_human_label(label: str) -> bool:
    """Whether a model label is a person (voice, whistle, footsteps).

    Compares only the first word of the scientific name, so a bird whose
    epithet merely contains "homo" (Catamenia homochroa) stays a bird.
    """
    words = get_scientific_name(label).split(maxsplit=1)
    return bool(words) and words[0].lower() in _HUMAN_GENERA


# ---------------------------------------------------------------------------
# Model-specific label parsers (used by model classes for inference only)
# ---------------------------------------------------------------------------

def parse_geomodel_labels(path: str) -> list[tuple[str, str, str]]:
    """Parse geomodel tab-delimited labels file.

    Format: birdnetId<TAB>scientificName<TAB>commonName

    Returns:
        List of (species_code, scientific_name, common_name) tuples
        in model output order (index = position in list).
    """
    labels = []
    with open(path, encoding='utf-8-sig') as f:
        for line in f:
            parts = line.rstrip('\n').split('\t')
            if len(parts) >= 3:
                code, sci, com = parts[0].strip(), parts[1].strip(), parts[2].strip()
            elif len(parts) == 2:
                code, sci = parts[0].strip(), parts[1].strip()
                com = sci
            else:
                code = sci = com = parts[0].strip()
            if sci:
                labels.append((code, sci, com))
    return labels


# V3.0 taxon groups that are sounds, not animals (gun, engine, music, ...).
NON_ANIMAL_GROUPS = frozenset({'Anthropogenic', 'Geophony', 'Music'})


def parse_v3_labels(path: str) -> list[tuple[str, str, str]]:
    """Parse the BirdNET+ V3.0 comma-delimited labels CSV.

    Uses the ``scientific_name``, ``common_name`` and ``taxon_group`` columns.

    Returns:
        List of (scientific_name, common_name, taxon_group) tuples in model
        output order.
    """
    labels = []
    with open(path, newline='', encoding='utf-8-sig') as f:
        for row in csv.DictReader(f):
            sci = (row.get('scientific_name') or '').strip()
            com = (row.get('common_name') or '').strip()
            if sci and com:
                labels.append((sci, com, (row.get('taxon_group') or '').strip()))
    return labels
