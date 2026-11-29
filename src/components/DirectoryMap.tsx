import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useEffect, useRef, useState } from 'react'
import { categoryOf, INACTIVE_COLOR, type Place } from '../lib/directory'
import { NAMIBIA } from '../lib/namibia'

// OpenStreetMap needs no key. Set the VITE_MAP_* variables to switch provider.
const TILE_URL = (import.meta.env.VITE_MAP_TILE_URL as string | undefined) || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const ATTRIBUTION = (import.meta.env.VITE_MAP_ATTRIBUTION as string | undefined)
  || '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors'
const BORDER = NAMIBIA.map(([lon, lat]) => [lat, lon] as L.LatLngTuple)
const COUNTRY = L.latLngBounds(BORDER)

/** Built from constants only: no place text ever reaches this HTML. */
function pinIcon(color: string, big: boolean) {
  const s = big ? 40 : 30
  return L.divIcon({
    className: 'directory-pin', iconSize: [s, s], iconAnchor: [s / 2, s], tooltipAnchor: [0, -s],
    html: `<svg viewBox="0 0 24 24" width="${s}" height="${s}" aria-hidden="true"><path d="M12 23s8-7.2 8-13a8 8 0 1 0-16 0c0 5.8 8 13 8 13z" fill="${color}" stroke="#fff" stroke-width="1.5"/><circle cx="12" cy="10" r="3" fill="#fff"/></svg>`,
  })
}

export interface Pin { lat: number; lon: number; color: string }

/** `placing` switches the map to pin placement: click anywhere, or drag the pin. */
export function DirectoryMap({ places, selected, onSelect, placing, pin, focus, onPin }: {
  places: Place[]
  selected: Place | null
  onSelect: (id: string) => void
  placing: boolean
  pin: Pin | null
  /** Move the view here; a new object moves it again. */
  focus: { lat: number; lon: number; zoom: number } | null
  onPin: (lat: number, lon: number) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const markers = useRef<L.LayerGroup | null>(null)
  const cb = useRef({ onSelect, onPin, placing })
  useEffect(() => { cb.current = { onSelect, onPin, placing } })
  const [tileProblem, setTileProblem] = useState(false)

  useEffect(() => {
    const m = L.map(box.current!, { maxBounds: COUNTRY.pad(0.35), maxBoundsViscosity: 0.8, minZoom: 4, zoomSnap: 0.5 }).fitBounds(COUNTRY)
    map.current = m
    let failures = 0
    L.tileLayer(TILE_URL, { attribution: ATTRIBUTION, maxZoom: 19 })
      .on('tileerror', () => { if (++failures >= 3) setTileProblem(true) })
      .on('tileload', () => { failures = 0; setTileProblem(false) })
      .addTo(m)
    L.polygon(BORDER, { color: '#2f4d85', weight: 1.5, fill: false, interactive: false }).addTo(m)
    markers.current = L.layerGroup().addTo(m)
    m.on('click', (e) => { if (cb.current.placing) cb.current.onPin(e.latlng.lat, e.latlng.lng) })
    const ro = new ResizeObserver(() => m.invalidateSize())
    ro.observe(box.current!)
    return () => { ro.disconnect(); m.remove(); map.current = null }
  }, [])

  // Not through className: React would overwrite the classes Leaflet adds to this element.
  useEffect(() => { box.current?.classList.toggle('is-placing', placing) }, [placing])

  const selId = selected?.id
  useEffect(() => {
    const g = markers.current
    if (!g) return
    g.clearLayers()
    for (const p of places) {
      const label = document.createElement('span')
      label.textContent = `${p.name}, ${p.town}${p.is_active ? '' : ' (inactive)'}`
      const mk = L.marker([p.latitude, p.longitude], {
        icon: pinIcon(p.is_active ? categoryOf(p.category).color : INACTIVE_COLOR, p.id === selId),
        zIndexOffset: p.id === selId ? 1000 : 0, opacity: placing ? 0.45 : 1, keyboard: !placing, interactive: !placing,
      }).bindTooltip(label, { direction: 'top' })
      mk.on('click', () => cb.current.onSelect(p.id))
      mk.addTo(g)
      mk.getElement()?.setAttribute('aria-label', label.textContent)
    }
  }, [places, selId, placing])

  // Bring the chosen place into view, zooming in only when zoomed far out.
  const lat = selected?.latitude, lon = selected?.longitude
  useEffect(() => {
    const m = map.current
    if (m && selId && lat !== undefined && lon !== undefined) m.setView([lat, lon], Math.max(m.getZoom(), 8))
  }, [selId, lat, lon])

  useEffect(() => { if (focus) map.current?.setView([focus.lat, focus.lon], focus.zoom) }, [focus])

  const pinLat = pin?.lat, pinLon = pin?.lon, pinColor = pin?.color
  useEffect(() => {
    const m = map.current
    if (!m || pinLat === undefined || pinLon === undefined || !pinColor) return
    const mk = L.marker([pinLat, pinLon], { icon: pinIcon(pinColor, true), draggable: true, zIndexOffset: 2000, autoPan: true }).addTo(m)
    mk.getElement()?.setAttribute('aria-label', 'Pin being placed. Drag it to move it.')
    mk.on('dragend', () => { const p = mk.getLatLng(); cb.current.onPin(p.lat, p.lng) })
    return () => { mk.remove() }
  }, [pinLat, pinLon, pinColor])

  return (
    <div className="relative isolate z-0 h-full">
      <div ref={box} className="directory-map h-full rounded-2xl" role="region" aria-label="Map of Namibia" />
      <button type="button" onClick={() => map.current?.fitBounds(COUNTRY)} className="absolute right-3 top-3 z-[1000] glass-strong rounded-xl px-3 py-1.5 text-xs font-medium">Whole country</button>
      {tileProblem && <p role="status" className="absolute inset-x-3 bottom-8 z-[1000] glass-strong rounded-xl px-3 py-2 text-xs">The street map could not be loaded. Pins and contact details still work.</p>}
    </div>
  )
}
