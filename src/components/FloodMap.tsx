import { useEffect, useRef } from 'react';
import { UserLocation, ZoneLevel } from '@/types/flood';
import { MapContainer, TileLayer, Marker, Circle, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Navigation } from 'lucide-react';
import type { MockFloodZone } from '@/hooks/useFloodMonitoring';

interface FloodMapProps {
  location: UserLocation | null;
  floodLat: number | null;
  floodLng: number | null;
  riskLevel: ZoneLevel;
  floodZones: MockFloodZone[];
}

// Fix for default marker icons in Leaflet with Vite
import icon from 'leaflet/dist/images/marker-icon.png';
import iconShadow from 'leaflet/dist/images/marker-shadow.png';

const DefaultIcon = L.icon({
  iconUrl: icon,
  shadowUrl: iconShadow,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41]
});

L.Marker.prototype.options.icon = DefaultIcon;

const zoneColors: Record<ZoneLevel, string> = {
  danger: '#ef4444',
  warning: '#f59e0b',
  safe: '#10b981',
};

// Component to update map view when location changes
function MapUpdater({ lat, lng }: { lat: number | null; lng: number | null }) {
  const map = useMap();
  
  useEffect(() => {
    if (lat !== null && lng !== null) {
      map.setView([lat, lng], 12);
    }
  }, [lat, lng, map]);
  
  return null;
}

export function FloodMap({ location, floodLat, floodLng, riskLevel, floodZones }: FloodMapProps) {
  const mapRef = useRef<L.Map | null>(null);

  // Determine center coordinates - prefer flood monitoring location, fallback to location prop
  const centerLat = floodLat ?? location?.lat ?? 28.6139;
  const centerLng = floodLng ?? location?.lng ?? 77.2090;

  // Use flood zones from hook (already filtered/generated around user location)
  const nearbyZones = floodZones || [];

  return (
    <div className="rounded-2xl bg-card border border-border overflow-hidden">
      <div className="p-4 border-b border-border">
        <h3 className="text-lg font-semibold flex items-center gap-2">
          <Navigation className="text-accent" size={20} />
          Live Flood Zone Map - India
        </h3>
        <p className="text-xs text-muted-foreground mt-1">Real-time flood monitoring across major regions</p>
      </div>

      <div className="relative aspect-[4/3] bg-background/50">
        <MapContainer
          center={[centerLat, centerLng]}
          zoom={10}
          style={{ height: '100%', width: '100%' }}
          scrollWheelZoom={true}
          ref={mapRef}
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          
          <MapUpdater lat={floodLat} lng={floodLng} />

          {/* User's current location marker */}
          {(floodLat !== null && floodLng !== null) && (
            <Marker
              position={[floodLat, floodLng]}
              icon={L.divIcon({
                className: 'custom-marker',
                html: `<div style="
                  width: 20px;
                  height: 20px;
                  border-radius: 50%;
                  background-color: hsl(var(--primary));
                  border: 3px solid white;
                  box-shadow: 0 2px 8px rgba(0,0,0,0.3);
                "></div>`,
                iconSize: [20, 20],
                iconAnchor: [10, 10],
              })}
            />
          )}

          {/* Flood-prone zones as circles */}
          {nearbyZones.map((zone) => (
            <Circle
              key={zone.id}
              center={[zone.lat, zone.lng]}
              radius={zone.radius}
              pathOptions={{
                color: zoneColors[zone.level],
                fillColor: zoneColors[zone.level],
                fillOpacity: zone.level === 'danger' ? 0.3 : zone.level === 'warning' ? 0.2 : 0.1,
                weight: 2,
              }}
            >
              <Popup>
                <div className="p-2">
                  <h4 className="font-semibold">{zone.name}</h4>
                  <p className="text-sm text-muted-foreground">
                    Risk Level: <span className="font-medium">{zone.level}</span>
                  </p>
                </div>
              </Popup>
            </Circle>
          ))}

          {/* Current risk level circle around user location */}
          {(floodLat !== null && floodLng !== null && riskLevel !== 'safe') && (
            <Circle
              center={[floodLat, floodLng]}
              radius={riskLevel === 'danger' ? 2000 : 1500}
              pathOptions={{
                color: zoneColors[riskLevel],
                fillColor: zoneColors[riskLevel],
                fillOpacity: 0.2,
                weight: 3,
                dashArray: '10, 5',
              }}
            >
              <Popup>
                <div className="p-2">
                  <h4 className="font-semibold">Your Location</h4>
                  <p className="text-sm">
                    Current Risk: <span className="font-medium">{riskLevel}</span>
                  </p>
                </div>
              </Popup>
            </Circle>
          )}
        </MapContainer>

        {/* Legend */}
        <div className="absolute bottom-4 left-4 bg-background/90 backdrop-blur-sm rounded-lg p-3 border border-border z-[1000]">
          <p className="text-xs font-medium mb-2">Zone Status</p>
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded-full bg-destructive" />
              <span className="text-xs">Danger Zone</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded-full bg-zone-warning" />
              <span className="text-xs">Warning Zone</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded-full bg-zone-safe" />
              <span className="text-xs">Safe Zone</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded-full bg-primary" />
              <span className="text-xs">Your Location</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
