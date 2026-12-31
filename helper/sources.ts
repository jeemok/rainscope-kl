export const STATES = ['PLS', 'KDH', 'PNG', 'PRK', 'SEL', 'WLH', 'PTJ', 'NSN', 'MLK', 'JHR', 'PHG', 'TRG', 'KEL', 'SRK', 'SAB', 'WLP'] as const;
export const UA = 'weather-dashboard/1.0';

export const rainUrl = (state: string) =>
  `https://publicinfobanjir.water.gov.my/wp-content/themes/shapely/agency/searchresultrainfall.php?state=${state}&district=ALL&station=ALL&language=1&loginStatus=0`;
export const AIRPORTS_URL = 'https://aviationweather.gov/api/data/metar?bbox=0.8,99.5,7.5,119.5&format=json';
