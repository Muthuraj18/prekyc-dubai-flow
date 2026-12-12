/**
 * India geofence for the IPV step — the client must record their IPV from
 * within India.
 *
 * The mainland outline is a simplified polygon of India's land borders
 * (traced along the Pakistan, Nepal, Bhutan, Bangladesh and Myanmar
 * borders) and a coastline pushed slightly out to sea, so a GPS fix on a
 * beach or port is never rejected. Andaman & Nicobar and Lakshadweep are
 * covered by boxes. A plain lat/lng bounding box is NOT enough: it would let
 * through Lahore, Karachi, Kathmandu, Dhaka, Colombo, etc.
 *
 * Keep the polygon in sync between the frontend (client/src/lib/indiaGeoFence.js)
 * and the Lambda (server/utils/indiaGeoFence.js).
 */

export const OUTSIDE_INDIA_MESSAGE =
  'IPV is allowed only for clients located within India. You appear to be outside India — please complete your IPV from within India.'

// [longitude, latitude], clockwise from Sir Creek (Gujarat / Sindh border).
const INDIA_MAINLAND = [
  // Pakistan border: Gujarat → Rajasthan → Punjab
  [68.15, 23.65], [68.75, 24.3], [69.6, 24.28], [70.6, 24.4], [71.1, 24.65],
  [70.85, 25.15], [70.27, 25.72], [69.6, 26.35], [69.48, 26.9], [70.05, 27.65],
  [70.6, 28.0], [71.85, 27.95], [72.35, 28.75], [72.95, 29.05], [73.4, 29.95],
  [73.85, 30.35], [74.5, 30.95], [74.53, 31.15], [74.57, 31.6], [74.6, 31.85],
  [75.03, 32.03], [75.38, 32.27],
  // Jammu working boundary + Line of Control
  [74.95, 32.45], [74.65, 32.65], [74.68, 32.85], [74.3, 33.0], [74.1, 33.25],
  [74.0, 33.6], [73.95, 33.85], [73.95, 34.15], [73.8, 34.55], [74.3, 34.78],
  [75.0, 34.68], [75.7, 34.55], [76.4, 34.75], [76.75, 34.95], [77.0, 35.1],
  [77.8, 35.5],
  // Ladakh / Himachal / Uttarakhand northern border
  [78.3, 35.4], [79.6, 35.6], [80.3, 35.3], [80.25, 34.6], [79.5, 34.1],
  [79.0, 33.2], [79.5, 32.7], [78.75, 32.6], [78.8, 31.95], [78.95, 31.3],
  [79.65, 30.95], [80.25, 30.45], [80.95, 30.2],
  // Nepal border
  [80.55, 29.75], [80.05, 28.85], [80.5, 28.6], [81.1, 28.4], [81.7, 27.95],
  [82.7, 27.45], [83.4, 27.4], [84.1, 27.5], [84.6, 27.25], [84.95, 26.95],
  [85.9, 26.55], [86.8, 26.38], [87.27, 26.43], [87.95, 26.45], [88.13, 26.45],
  [88.16, 26.68], [88.05, 27.0],
  // Sikkim, Bhutan (south & east), Arunachal (McMahon line)
  [88.0, 27.9], [88.6, 28.15], [88.9, 27.85], [88.95, 27.45], [88.85, 27.2], [89.0, 26.95],
  [89.6, 26.75], [90.5, 26.8], [91.4, 26.8], [92.1, 26.9], [92.05, 27.4],
  [91.65, 27.5], [91.65, 27.85], [92.5, 27.95], [93.3, 28.6], [94.3, 29.3],
  [95.4, 29.1], [96.1, 29.5], [96.6, 29.0], [97.4, 28.3],
  // Myanmar border
  [97.1, 27.7], [96.2, 27.25], [95.6, 26.85], [95.15, 26.3], [95.2, 25.95],
  [94.6, 25.15], [94.75, 24.7], [94.35, 24.25], [93.95, 23.9], [93.4, 23.6],
  [93.4, 23.0], [93.15, 22.3], [92.65, 21.9],
  // Bangladesh border: Mizoram → Tripura → Assam/Meghalaya → West Bengal
  [92.45, 22.4], [92.25, 22.95], [92.25, 23.6], [91.95, 23.4], [91.75, 22.95],
  [91.5, 23.05], [91.35, 23.35], [91.15, 23.5], [91.22, 23.85], [91.45, 24.1],
  [91.7, 24.2], [92.05, 24.3], [92.2, 24.55], [92.25, 24.9], [92.05, 25.15],
  [91.2, 25.2], [90.4, 25.15], [89.85, 25.3], [89.85, 25.95], [89.6, 26.2],
  [89.05, 26.35], [88.7, 26.3], [88.45, 26.5], [88.35, 26.3], [88.45, 26.0],
  [88.4, 25.7], [88.6, 25.45], [88.9, 25.4], [89.0, 25.28], [88.85, 25.15], [88.45, 25.2],
  [88.25, 24.95], [88.1, 24.6], [88.7, 24.25], [88.75, 23.85], [88.6, 23.6],
  [88.75, 23.3], [88.88, 23.05], [89.0, 22.5], [89.1, 21.75],
  // East coast (pushed ~0.2° offshore)
  [89.1, 21.3], [87.6, 21.3], [87.0, 20.8], [86.8, 19.9], [85.8, 19.5],
  [84.9, 18.95], [83.6, 17.5], [82.5, 16.45], [81.3, 15.95], [80.4, 15.3],
  [80.4, 13.3], [80.0, 11.8], [80.0, 10.35],
  // Palk Bay / Gulf of Mannar (kept north of Sri Lanka's Jaffna peninsula)
  [79.45, 10.0], [79.55, 9.15], [78.3, 8.4], [77.5, 7.85],
  // West coast (pushed ~0.2° offshore)
  [76.6, 8.4], [76.0, 9.6], [75.6, 11.2], [74.65, 12.9], [74.0, 14.7],
  [73.5, 15.6], [73.1, 17.0], [72.65, 18.9], [72.55, 20.4], [72.5, 21.0],
  [71.0, 20.5], [70.2, 20.7], [69.4, 21.5], [68.75, 22.25], [68.4, 23.0],
]

// Island territories as [minLng, minLat, maxLng, maxLat].
const INDIA_ISLAND_BOXES = [
  [92.15, 6.6, 94.05, 13.75], // Andaman & Nicobar Islands
  [71.6, 7.9, 74.0, 12.4], // Lakshadweep
]

function pointInPolygon(lng, lat, polygon) {
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i]
    const [xj, yj] = polygon[j]
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
      inside = !inside
    }
  }
  return inside
}

/** true when the coordinate falls within India (mainland or islands). */
export function isWithinIndia(latitude, longitude) {
  const lat = Number(latitude)
  const lng = Number(longitude)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false

  if (INDIA_ISLAND_BOXES.some(([x1, y1, x2, y2]) => lng >= x1 && lng <= x2 && lat >= y1 && lat <= y2)) {
    return true
  }
  return pointInPolygon(lng, lat, INDIA_MAINLAND)
}
