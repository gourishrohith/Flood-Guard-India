import { useState, useEffect, useCallback, useRef } from 'react';
import { ZoneLevel, Alert } from '@/types/flood';

interface WeatherResponse {
  weather: Array<{
    main: string;
    description: string;
    icon: string;
  }>;
  main: {
    temp: number;
    feels_like: number;
    humidity: number;
    pressure: number;
    visibility?: number;
  };
  rain?: {
    '1h'?: number; // mm in last hour
    '3h'?: number; // mm in last 3 hours
  };
  wind: {
    speed: number;
    deg: number;
  };
  clouds: {
    all: number;
  };
}

interface FloodMonitoringResult {
  latitude: number | null;
  longitude: number | null;
  rainfall: number | null; // mm/h
  riskLevel: ZoneLevel;
  alerts: Alert[];
  loading: boolean;
  error: string | null;
  refetch: () => void;
  floodZones: MockFloodZone[]; // Dynamic mock flood zones
}

// Default fallback location (Delhi, India)
const DEFAULT_LAT = 28.6139;
const DEFAULT_LNG = 77.2090;

/**
 * Generate dynamic mock flood zones around a given location
 */
export interface MockFloodZone {
  id: string;
  lat: number;
  lng: number;
  level: ZoneLevel;
  name: string;
  radius: number; // in meters
  waterLevel: number;
  riskPercentage: number;
}

const generateMockFloodZones = (centerLat: number, centerLng: number): MockFloodZone[] => {
  const zones: MockFloodZone[] = [];
  const zoneCount = 5;
  
  // Generate zones in a circular pattern around the center
  for (let i = 0; i < zoneCount; i++) {
    const angle = (i * 360) / zoneCount; // Distribute evenly around circle
    const distance = 0.05 + (i * 0.02); // 5-15km away (in degrees, roughly)
    const radians = (angle * Math.PI) / 180;
    
    // Calculate offset (rough approximation for small distances)
    const latOffset = distance * Math.cos(radians);
    const lngOffset = distance * Math.sin(radians);
    
    const zoneLat = centerLat + latOffset;
    const zoneLng = centerLng + lngOffset;
    
    // Assign risk levels in a pattern: danger, warning, safe, warning, danger
    const levels: ZoneLevel[] = ['danger', 'warning', 'safe', 'warning', 'danger'];
    const level = levels[i % levels.length];
    
    // Generate zone data based on risk level
    const waterLevel = level === 'danger' ? 4.5 + Math.random() * 1.5 : 
                      level === 'warning' ? 2.0 + Math.random() * 1.5 : 
                      0.5 + Math.random() * 1.0;
    
    const riskPercentage = level === 'danger' ? 75 + Math.random() * 20 :
                          level === 'warning' ? 40 + Math.random() * 25 :
                          10 + Math.random() * 15;
    
    zones.push({
      id: `zone-${i + 1}-${Date.now()}`,
      lat: zoneLat,
      lng: zoneLng,
      level,
      name: `Flood Zone ${i + 1}`,
      radius: level === 'danger' ? 5000 : level === 'warning' ? 3000 : 2000,
      waterLevel,
      riskPercentage: Math.round(riskPercentage),
    });
  }
  
  return zones;
};

/**
 * Custom hook for flood monitoring that combines location tracking,
 * weather data fetching, and flood risk calculation.
 * 
 * Risk calculation:
 * - Safe: < 10mm/h
 * - Warning: 10-30mm/h
 * - Danger: > 30mm/h
 * 
 * @returns {FloodMonitoringResult} Object containing latitude, longitude, rainfall, risk level, alerts, and status
 */
export function useFloodMonitoring(): FloodMonitoringResult {
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [rainfall, setRainfall] = useState<number | null>(null);
  const [riskLevel, setRiskLevel] = useState<ZoneLevel>('safe');
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [floodZones, setFloodZones] = useState<MockFloodZone[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const watchIdRef = useRef<number | null>(null);
  const weatherIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const lastRiskLevelRef = useRef<ZoneLevel>('safe');
  const permissionDeniedRef = useRef(false);

  /**
   * Get address from coordinates (for alerts)
   */
  const getAddressFromCoordinates = useCallback(async (lat: number, lng: number): Promise<string> => {
    try {
      const response = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`
      );
      
      if (!response.ok) {
        throw new Error('Geocoding failed');
      }

      const data = await response.json();
      return data.display_name || `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
    } catch (err) {
      console.warn('Reverse geocoding error:', err);
      return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
    }
  }, []);

  /**
   * Fetch weather data from OpenWeatherMap API
   */
  const fetchWeatherData = useCallback(async (lat: number, lng: number): Promise<WeatherResponse | null> => {
    const apiKey = '3e0809955530e3c4b1f4139079b5eb3f';
    
    if (!apiKey) {
      console.warn('OpenWeatherMap API key not found. Using fallback data.');
      return null;
    }

    try {
      const response = await fetch(
        `https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lng}&appid=${apiKey}&units=metric`
      );

      if (!response.ok) {
        if (response.status === 401) {
          throw new Error('Invalid API key');
        }
        throw new Error(`Weather API error: ${response.statusText}`);
      }

      const data: WeatherResponse = await response.json();
      return data;
    } catch (err) {
      console.error('Error fetching weather:', err);
      throw err;
    }
  }, []);

  /**
   * Calculate flood risk level based on rainfall (mm/h)
   * Safe: < 10mm, Warning: 10-30mm, Danger: > 30mm
   */
  const calculateFloodRisk = useCallback((rainfallMm: number): ZoneLevel => {
    if (rainfallMm >= 30) {
      return 'danger';
    } else if (rainfallMm >= 10) {
      return 'warning';
    }
    return 'safe';
  }, []);


  /**
   * Generate alerts based on risk level and rainfall
   */
  const generateAlerts = useCallback(async (
    risk: ZoneLevel,
    rainfallMm: number,
    lat: number,
    lng: number
  ): Promise<Alert[]> => {
    const newAlerts: Alert[] = [];
    const address = await getAddressFromCoordinates(lat, lng);

    // Risk-based alerts
    if (risk === 'danger') {
      newAlerts.push({
        id: `danger-${Date.now()}`,
        type: 'danger',
        message: `⚠️ DANGER! High flood risk detected (${rainfallMm.toFixed(1)}mm/h). Seek higher ground immediately!`,
        timestamp: new Date(),
        location: address,
      });
    } else if (risk === 'warning') {
      newAlerts.push({
        id: `warning-${Date.now()}`,
        type: 'warning',
        message: `⚡ CAUTION: Moderate flood risk (${rainfallMm.toFixed(1)}mm/h). Stay alert and monitor updates.`,
        timestamp: new Date(),
        location: address,
      });
    }

    return newAlerts;
  }, [getAddressFromCoordinates]);

  /**
   * Update location and fetch weather data
   */
  const updateLocationAndWeather = useCallback(async (lat: number, lng: number) => {
    try {
      setLatitude(lat);
      setLongitude(lng);

      // Generate dynamic mock flood zones around the location
      const zones = generateMockFloodZones(lat, lng);
      setFloodZones(zones);

      // Fetch weather data
      const weather = await fetchWeatherData(lat, lng);
      
      // Extract rainfall (mm/h)
      const currentRainfall = weather?.rain?.['1h'] || 0;
      setRainfall(currentRainfall);

      // Calculate risk level based on rainfall
      const risk = calculateFloodRisk(currentRainfall);
      setRiskLevel(risk);

      // Generate alerts if risk level changed
      if (risk !== lastRiskLevelRef.current) {
        const newAlerts = await generateAlerts(risk, currentRainfall, lat, lng);
        if (newAlerts.length > 0) {
          setAlerts(prev => [...newAlerts, ...prev].slice(0, 20)); // Keep last 20 alerts
        }
        lastRiskLevelRef.current = risk;
      }

      setLoading(false);
      setError(null);
    } catch (err) {
      console.error('Error updating location and weather:', err);
      setError(err instanceof Error ? err.message : 'Failed to update monitoring data');
      setLoading(false);
    }
  }, [fetchWeatherData, calculateFloodRisk, generateAlerts]);

  /**
   * Initialize location tracking with error handling and fallback
   */
  const initializeLocation = useCallback(() => {
    setLoading(true);
    setError(null);

    if (!navigator.geolocation) {
      console.warn('Geolocation not supported, using fallback location');
      // Use fallback location
      updateLocationAndWeather(DEFAULT_LAT, DEFAULT_LNG);
      return;
    }

    // Get current position
    navigator.geolocation.getCurrentPosition(
      (position) => {
        updateLocationAndWeather(position.coords.latitude, position.coords.longitude);
        permissionDeniedRef.current = false;
      },
      (err) => {
        console.warn('Geolocation error:', err.message, err.code);
        
        // Handle different error types gracefully
        let errorMessage = 'Location access failed';
        
        switch (err.code) {
          case 1: // PERMISSION_DENIED
            permissionDeniedRef.current = true;
            errorMessage = 'Location permission denied';
            if (Notification.permission === 'default') {
              Notification.requestPermission().catch(console.warn);
            }
            break;
          case 2: // POSITION_UNAVAILABLE
            errorMessage = 'Location information unavailable';
            break;
          case 3: // TIMEOUT
            errorMessage = 'Location request timed out';
            break;
          default:
            errorMessage = `Location error: ${err.message}`;
        }
        
        // Log error but don't show alert for timeout (user might be in area with poor GPS)
        if (err.code !== 3) {
          console.warn(`${errorMessage}. Using default location (Delhi, India).`);
        } else {
          console.info('Location request timed out. Using default location (Delhi, India) for demo purposes.');
        }
        
        // Always use fallback location for demo purposes
        updateLocationAndWeather(DEFAULT_LAT, DEFAULT_LNG);
      },
      { 
        enableHighAccuracy: true, 
        timeout: 15000, // 15 seconds timeout
        maximumAge: 60000 // Accept cached position up to 1 minute old
      }
    );

    // Watch position for real-time updates
    watchIdRef.current = navigator.geolocation.watchPosition(
      (position) => {
        updateLocationAndWeather(position.coords.latitude, position.coords.longitude);
      },
      (err) => {
        console.warn('Geolocation watch error:', err.message);
        // Don't show alert on watch errors, just log
      },
      { 
        enableHighAccuracy: true,
        maximumAge: 300000 // Update every 5 minutes
      }
    );
  }, [updateLocationAndWeather]);

  /**
   * Refetch weather data manually
   */
  const refetch = useCallback(() => {
    if (latitude !== null && longitude !== null) {
      updateLocationAndWeather(latitude, longitude);
    } else {
      initializeLocation();
    }
  }, [latitude, longitude, updateLocationAndWeather, initializeLocation]);

  /**
   * Set up periodic weather updates (every 5 minutes)
   */
  useEffect(() => {
    if (latitude !== null && longitude !== null) {
      // Update weather every 5 minutes
      weatherIntervalRef.current = setInterval(() => {
        if (latitude !== null && longitude !== null) {
          fetchWeatherData(latitude, longitude)
            .then(weather => {
              const currentRainfall = weather?.rain?.['1h'] || 0;
              setRainfall(currentRainfall);
              
              const risk = calculateFloodRisk(currentRainfall);
              setRiskLevel(risk);

              if (risk !== lastRiskLevelRef.current) {
                generateAlerts(risk, currentRainfall, latitude, longitude)
                  .then(newAlerts => {
                    if (newAlerts.length > 0) {
                      setAlerts(prev => [...newAlerts, ...prev].slice(0, 20));
                    }
                  })
                  .catch(err => console.error('Error generating alerts:', err));
                lastRiskLevelRef.current = risk;
              }
            })
            .catch(err => {
              console.error('Error refreshing weather:', err);
            });
        }
      }, 5 * 60 * 1000); // 5 minutes
    }

    return () => {
      if (weatherIntervalRef.current) {
        clearInterval(weatherIntervalRef.current);
      }
    };
  }, [latitude, longitude, fetchWeatherData, calculateFloodRisk, generateAlerts]);

  /**
   * Initialize on mount
   */
  useEffect(() => {
    initializeLocation();

    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
      if (weatherIntervalRef.current) {
        clearInterval(weatherIntervalRef.current);
      }
    };
  }, [initializeLocation]);

  return {
    latitude,
    longitude,
    rainfall,
    riskLevel,
    alerts,
    loading,
    error,
    refetch,
    floodZones,
  };
}

