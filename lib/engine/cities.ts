// Multi-city expansion for whole-country searches (2026-12-17 deep
// search): a single whole-country Overpass area query times out for
// large countries (measured: CN area query 504s on the only working
// mirror, Nominatim "software in China" returns []), so a country
// search fans out to its major business cities with ordinary
// radius queries and merges/dedupes the results. Coordinates are
// city centres (public geographic facts). Countries not listed keep
// the area + Nominatim + search-API legs.
export interface CitySeed { name: string; lat: number; lon: number }

export const CITY_EXPANSION: Record<string, CitySeed[]> = {
  CN: [
    { name: "Shenzhen", lat: 22.5431, lon: 114.0579 },
    { name: "Beijing", lat: 39.9042, lon: 116.4074 },
    { name: "Shanghai", lat: 31.2304, lon: 121.4737 },
    { name: "Guangzhou", lat: 23.1291, lon: 113.2644 },
    { name: "Hangzhou", lat: 30.2741, lon: 120.1551 },
    { name: "Chengdu", lat: 30.5728, lon: 104.0668 },
    { name: "Wuhan", lat: 30.5928, lon: 114.3055 },
    { name: "Nanjing", lat: 32.0603, lon: 118.7969 },
    { name: "Tianjin", lat: 39.3434, lon: 117.3616 },
    { name: "Chongqing", lat: 29.563, lon: 106.5516 },
    { name: "Suzhou", lat: 31.2989, lon: 120.5853 },
    { name: "Xi'an", lat: 34.3416, lon: 108.9398 },
  ],
  IN: [
    { name: "Bengaluru", lat: 12.9716, lon: 77.5946 },
    { name: "Mumbai", lat: 19.076, lon: 72.8777 },
    { name: "Delhi", lat: 28.6139, lon: 77.209 },
    { name: "Hyderabad", lat: 17.385, lon: 78.4867 },
    { name: "Chennai", lat: 13.0827, lon: 80.2707 },
    { name: "Pune", lat: 18.5204, lon: 73.8567 },
    { name: "Kolkata", lat: 22.5726, lon: 88.3639 },
    { name: "Ahmedabad", lat: 23.0225, lon: 72.5714 },
  ],
  US: [
    { name: "New York", lat: 40.7128, lon: -74.006 },
    { name: "Los Angeles", lat: 34.0522, lon: -118.2437 },
    { name: "Chicago", lat: 41.8781, lon: -87.6298 },
    { name: "Houston", lat: 29.7604, lon: -95.3698 },
    { name: "San Francisco", lat: 37.7749, lon: -122.4194 },
    { name: "Seattle", lat: 47.6062, lon: -122.3321 },
    { name: "Austin", lat: 30.2672, lon: -97.7431 },
    { name: "Miami", lat: 25.7617, lon: -80.1918 },
  ],
  DE: [
    { name: "Berlin", lat: 52.52, lon: 13.405 },
    { name: "Munich", lat: 48.1351, lon: 11.582 },
    { name: "Hamburg", lat: 53.5511, lon: 9.9937 },
    { name: "Frankfurt", lat: 50.1109, lon: 8.6821 },
    { name: "Cologne", lat: 50.9375, lon: 6.9603 },
    { name: "Stuttgart", lat: 48.7758, lon: 9.1829 },
  ],
  GB: [
    { name: "London", lat: 51.5074, lon: -0.1278 },
    { name: "Manchester", lat: 53.4808, lon: -2.2426 },
    { name: "Birmingham", lat: 52.4862, lon: -1.8904 },
    { name: "Leeds", lat: 53.8008, lon: -1.5491 },
    { name: "Glasgow", lat: 55.8642, lon: -4.2518 },
    { name: "Bristol", lat: 51.4545, lon: -2.5879 },
  ],
  AU: [
    { name: "Sydney", lat: -33.8688, lon: 151.2093 },
    { name: "Melbourne", lat: -37.8136, lon: 144.9631 },
    { name: "Brisbane", lat: -27.4698, lon: 153.0251 },
    { name: "Perth", lat: -31.9505, lon: 115.8605 },
    { name: "Adelaide", lat: -34.9285, lon: 138.6007 },
  ],
  CA: [
    { name: "Toronto", lat: 43.6532, lon: -79.3832 },
    { name: "Vancouver", lat: 49.2827, lon: -123.1207 },
    { name: "Montreal", lat: 45.5019, lon: -73.5674 },
    { name: "Calgary", lat: 51.0447, lon: -114.0719 },
    { name: "Ottawa", lat: 45.4215, lon: -75.6972 },
  ],
  JP: [
    { name: "Tokyo", lat: 35.6762, lon: 139.6503 },
    { name: "Osaka", lat: 34.6937, lon: 135.5023 },
    { name: "Nagoya", lat: 35.1815, lon: 136.9066 },
    { name: "Fukuoka", lat: 33.5904, lon: 130.4017 },
    { name: "Sapporo", lat: 43.0618, lon: 141.3545 },
  ],
  BR: [
    { name: "São Paulo", lat: -23.5505, lon: -46.6333 },
    { name: "Rio de Janeiro", lat: -22.9068, lon: -43.1729 },
    { name: "Brasília", lat: -15.8267, lon: -47.9218 },
    { name: "Belo Horizonte", lat: -19.9167, lon: -43.9345 },
    { name: "Curitiba", lat: -25.4284, lon: -49.2733 },
  ],
  ID: [
    { name: "Jakarta", lat: -6.2088, lon: 106.8456 },
    { name: "Surabaya", lat: -7.2575, lon: 112.7521 },
    { name: "Bandung", lat: -6.9175, lon: 107.6191 },
    { name: "Medan", lat: 3.5952, lon: 98.6722 },
    { name: "Semarang", lat: -6.9667, lon: 110.4167 },
  ],
};

/** Cities to fan out to for a whole-country request of `limit` leads:
 *  small requests stay cheap (6 cities), deep requests (200-300)
 *  query every seeded city. Unknown country -> no expansion. */
export function expansionCities(countryCode: string | undefined, limit: number): CitySeed[] {
  const cities = countryCode ? CITY_EXPANSION[countryCode.toUpperCase()] : undefined;
  if (!cities) return [];
  return cities.slice(0, limit > 100 ? cities.length : limit > 30 ? 8 : 6);
}
