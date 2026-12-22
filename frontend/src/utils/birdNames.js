export function getDisplayCommonName(item) {
  if (!item) return ''
  return item.display_common_name || item.common_name || ''
}

// Every scientific name a species goes by: detections and saved lists may use
// one from before it was renamed
export function getScientificNames(item) {
  return [item.scientific_name, ...(item.other_names || [])]
}

export function getDisplaySpeciesName(item) {
  if (!item) return ''
  return item.displaySpecies || item.species || ''
}

export function matchesBirdQuery(item, rawQuery) {
  const query = (rawQuery || '').trim().toLowerCase()
  if (!query) return true

  const haystacks = [
    item?.display_common_name,
    item?.common_name,
    item?.scientific_name,
    item?.displaySpecies,
    item?.species,
  ]

  return haystacks.some(value => (value || '').toLowerCase().includes(query))
}
