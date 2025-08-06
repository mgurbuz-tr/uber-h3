import './style.css';
import { Map as MapOl, View as ViewOl } from 'ol';
import TileLayer from 'ol/layer/Tile';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import { OSM } from 'ol/source';
import { Style, Stroke, Fill, Circle as CircleStyle } from 'ol/style';
import { fromLonLat, toLonLat } from 'ol/proj';
import { randomPoint } from '@turf/random'
import { Feature } from 'ol';
import { Point, Polygon } from 'ol/geom';
import { latLngToCell, cellToLatLng, cellToBoundary, gridDisk } from 'h3-js';
import Select from 'ol/interaction/Select';

const STYLE_CONSTANTS = {
  SELECTED_POINT_RADIUS: 12,
  NEIGHBOR_POINT_RADIUS: 8,
  NORMAL_POINT_RADIUS: 5,
  
  SELECTED_STROKE_WIDTH: 3,
  NEIGHBOR_STROKE_WIDTH: 2,
  NORMAL_STROKE_WIDTH: 1,
  HEXAGON_SELECTED_STROKE_WIDTH: 3,
  HEXAGON_NEIGHBOR_STROKE_WIDTH: 2,
  HEXAGON_NORMAL_STROKE_WIDTH: 1,
  
  HEXAGON_LAYER_OPACITY: 0.9,
};

const MAP_CONSTANTS = {
  CENTER_LONGITUDE: 32.807,
  CENTER_LATITUDE: 39.943,
  
  INITIAL_ZOOM: 11,
  MAX_ZOOM: 15,
  MIN_ZOOM: 5,
  
  HIT_TOLERANCE: 5,
};

const H3_CONSTANTS = {
  DISTRICT_RESOLUTION: 8,
  GRID_DISK_RADIUS: 1,
};

const POINT_GENERATION = {
  POINT_COUNT: 1000,
  BBOX_MIN_LON: 32.65,
  BBOX_MIN_LAT: 39.8,
  BBOX_MAX_LON: 32.932,
  BBOX_MAX_LAT: 40.03,
};

const UI_CONSTANTS = {
  COORDINATE_PRECISION: 6,
  
  LAYER_REFRESH_TIMEOUT: 100,
  
  INFO_MARGIN_BOTTOM: 10,
};

let selectedFeature = null;
let selectedNeighbors = [];

// District-to-features mapping for performance optimization
const districtToFeaturesMap = new Map();

const pointsSource = new VectorSource({
});
const pointsLayer = new VectorLayer({
  source: pointsSource,
  style: function(feature) {
    if (selectedFeature && feature === selectedFeature) {
      return new Style({
        image: new CircleStyle({
          radius: STYLE_CONSTANTS.SELECTED_POINT_RADIUS,
            fill: new Fill({ color: '#FF1744' }),
          stroke: new Stroke({ color: '#FFFFFF', width: STYLE_CONSTANTS.SELECTED_STROKE_WIDTH })
        }),
      });
    }
    if (selectedFeature && selectedNeighbors.includes(feature)) {
      return new Style({
        image: new CircleStyle({
          radius: STYLE_CONSTANTS.NEIGHBOR_POINT_RADIUS,
          fill: new Fill({ color: '#FFD700' }),
          stroke: new Stroke({ color: '#FF8C00', width: STYLE_CONSTANTS.NEIGHBOR_STROKE_WIDTH })
        }),
      });
    }
    return new Style({
      image: new CircleStyle({
        radius: STYLE_CONSTANTS.NORMAL_POINT_RADIUS,
        fill: new Fill({ color: '#2196F3' }),
        stroke: new Stroke({ color: '#1976D2', width: STYLE_CONSTANTS.NORMAL_STROKE_WIDTH })
      }),
    });
  }
});

const districtHexagonSource = new VectorSource();
const districtHexagonLayer = new VectorLayer({
  source: districtHexagonSource,
  opacity: STYLE_CONSTANTS.HEXAGON_LAYER_OPACITY,
  style: function(feature) {
    const properties = feature.getProperties();
    const hexagonType = properties.hexagonType || 'normal';
    
    switch(hexagonType) {
      case 'selected':
        return new Style({
          stroke: new Stroke({
            color: '#FF6B35',
            width: STYLE_CONSTANTS.HEXAGON_SELECTED_STROKE_WIDTH
          }),
          fill: new Fill({
            color: 'rgba(255, 215, 0, 0.3)'
          })
        });
        
      case 'neighbor':
        return new Style({
          stroke: new Stroke({
            color: '#4A90E2',
            width: STYLE_CONSTANTS.HEXAGON_NEIGHBOR_STROKE_WIDTH
          }),
          fill: new Fill({
            color: 'rgba(74, 144, 226, 0.2)'
          })
        });
        
      case 'selectedPoint':
        return new Style({
          stroke: new Stroke({
            color: '#9C27B0',
            width: STYLE_CONSTANTS.HEXAGON_NEIGHBOR_STROKE_WIDTH
          }),
          fill: new Fill({
            color: 'rgba(156, 39, 176, 0.2)'
          })
        });
        
      default:
          return new Style({
          stroke: new Stroke({
            color: 'green',
            width: STYLE_CONSTANTS.HEXAGON_NORMAL_STROKE_WIDTH
          }),
          fill: new Fill({
            color: 'rgba(0, 255, 0, 0.05)'
          })
        });
    }
  }
});

const map = new MapOl({
  target: 'map',
  layers: [
    new TileLayer({ source: new OSM() }),
    districtHexagonLayer,
    pointsLayer,
  ],
  view: new ViewOl({
    center: fromLonLat([MAP_CONSTANTS.CENTER_LONGITUDE, MAP_CONSTANTS.CENTER_LATITUDE])  ,
    zoom: MAP_CONSTANTS.INITIAL_ZOOM,
    maxZoom: MAP_CONSTANTS.MAX_ZOOM,
    minZoom: MAP_CONSTANTS.MIN_ZOOM,
  }),
});


var points = new randomPoint(POINT_GENERATION.POINT_COUNT, { 
  bbox: [
    POINT_GENERATION.BBOX_MIN_LON, 
    POINT_GENERATION.BBOX_MIN_LAT, 
    POINT_GENERATION.BBOX_MAX_LON, 
    POINT_GENERATION.BBOX_MAX_LAT
  ] 
});

var features = points.features.map((feature) => {
  return new Feature({
    geometry: new Point(fromLonLat(feature.geometry.coordinates)) ,
  });
});

pointsSource.addFeatures(features);


const selectInteraction = new Select({
  layers: [pointsLayer],
  style: null,
  hitTolerance: MAP_CONSTANTS.HIT_TOLERANCE,
  multi: false
});

selectInteraction.on('select', function(event) {
  const selectedFeatures = event.selected;
  
  if (selectedFeatures.length > 0) {
    const clickedFeature = selectedFeatures[0];
    
    if (selectedFeature) {
      selectedFeature = null;
      selectedNeighbors = [];
    }
    
    selectedFeature = clickedFeature;
    const neighborData = findNeighborPoints(clickedFeature);
    selectedNeighbors = neighborData.neighborFeatures;
    
    updateHexagonLayers(neighborData);
    
    updateInfoPanel(clickedFeature, neighborData);
    
    pointsLayer.changed();
    districtHexagonLayer.changed();
    
    setTimeout(() => {
      districtHexagonLayer.changed();
    }, UI_CONSTANTS.LAYER_REFRESH_TIMEOUT);
    

  } else {
    clearSelection();
  }
});

map.addInteraction(selectInteraction);


function findNeighborPoints(clickedFeature) {
  const clickedCoords = clickedFeature.getGeometry().getCoordinates();
  const [lng, lat] = toLonLat(clickedCoords);
  
  const districtH3 = latLngToCell(lat, lng, H3_CONSTANTS.DISTRICT_RESOLUTION);
  
  const districtNeighbors = gridDisk(districtH3, H3_CONSTANTS.GRID_DISK_RADIUS);
  
  const neighborFeatures = [];
  
  districtNeighbors.forEach(neighborDistrictH3 => {
    const featuresInDistrict = districtToFeaturesMap.get(neighborDistrictH3);
    if (featuresInDistrict) {
      featuresInDistrict.forEach(feature => {
        if (feature !== clickedFeature) {
          neighborFeatures.push(feature);
        }
      });
    }
  });
  
  return {
    neighborFeatures,
    h3Indexes: {
      district: districtH3
    },
    neighborHexagons: {
      district: districtNeighbors
    }
  };
}

function updateHexagonLayers(neighborData) {
  districtHexagonSource.getFeatures().forEach(feature => {
    feature.setProperties({ hexagonType: 'normal' });
  });
  
  const { neighborHexagons, neighborFeatures } = neighborData;
  
  const clickedCoords = selectedFeature.getGeometry().getCoordinates();
  const [lng, lat] = toLonLat(clickedCoords);
  const clickedDistrictH3 = latLngToCell(lat, lng, H3_CONSTANTS.DISTRICT_RESOLUTION);
  
  districtHexagonSource.getFeatures().forEach(feature => {
    const properties = feature.getProperties();
    const h3Index = properties.h3Index;
    
    if (h3Index === clickedDistrictH3) {
      feature.setProperties({ ...properties, hexagonType: 'selected' });
    } else if (neighborHexagons.district.includes(h3Index)) {
      feature.setProperties({ ...properties, hexagonType: 'neighbor' });
    }
  });
  
  neighborFeatures.forEach(neighborFeature => {
    const neighborCoords = neighborFeature.getGeometry().getCoordinates();
    const [neighborLng, neighborLat] = toLonLat(neighborCoords);
    const neighborDistrictH3 = latLngToCell(neighborLat, neighborLng, H3_CONSTANTS.DISTRICT_RESOLUTION);
    
    districtHexagonSource.getFeatures().forEach(feature => {
      const properties = feature.getProperties();
      const h3Index = properties.h3Index;
      
      if (h3Index === neighborDistrictH3) {
        feature.setProperties({ ...properties, hexagonType: 'selectedPoint' });
      }
    });
  });
  
  districtHexagonLayer.changed();
}

function updateInfoPanel(clickedFeature, neighborData) {
  const infoContent = document.getElementById('info-content');
  const coords = clickedFeature.getGeometry().getCoordinates();
  const [lng, lat] = toLonLat(coords);
  
  const { neighborFeatures, h3Indexes } = neighborData;
  
  infoContent.innerHTML = `
    <div style="margin-bottom: ${UI_CONSTANTS.INFO_MARGIN_BOTTOM}px;">
      <strong>Seçili Nokta:</strong><br>
      Koordinatlar: ${lat.toFixed(UI_CONSTANTS.COORDINATE_PRECISION)}, ${lng.toFixed(UI_CONSTANTS.COORDINATE_PRECISION)}
    </div>
    
    <div style="margin-bottom: ${UI_CONSTANTS.INFO_MARGIN_BOTTOM}px;">
      <strong>District H3 İndeksi (Res 8):</strong><br>
      ${h3Indexes.district}
    </div>
    
    <div style="margin-bottom: ${UI_CONSTANTS.INFO_MARGIN_BOTTOM}px;">
      <strong>Komşu Noktalar:</strong><br>
      Bulunan komşu sayısı: ${neighborFeatures.length}
    </div>
    
    <div style="margin-bottom: ${UI_CONSTANTS.INFO_MARGIN_BOTTOM}px;">
      <strong>Komşu Hexagon Sayısı:</strong><br>
      District seviyesi: ${neighborData.neighborHexagons.district.length}
    </div>
  `;
 
}

function clearSelection() {
  selectedFeature = null;
  selectedNeighbors = [];
  
  selectInteraction.getFeatures().clear();
  
  districtHexagonSource.getFeatures().forEach(feature => {
    const properties = feature.getProperties();
    feature.setProperties({ ...properties, hexagonType: 'normal' });
  });
  
  const infoContent = document.getElementById('info-content');
  
  infoContent.innerHTML = '<p>Bir noktaya tıklayın...</p>';
  
  
  pointsLayer.changed();
  districtHexagonLayer.changed();
  
  setTimeout(() => {
    districtHexagonLayer.changed();
  }, UI_CONSTANTS.LAYER_REFRESH_TIMEOUT);
}


function createDistrictHexagonIndexes(features) {
  const districtIndexes = new Set();
  
  districtToFeaturesMap.clear();
  
  features.forEach((feature, index) => {
    const coordinates = feature.getGeometry().getCoordinates();
    const [lng, lat] = toLonLat(coordinates);
    
    const districtH3 = latLngToCell(lat, lng, H3_CONSTANTS.DISTRICT_RESOLUTION);
    
    if (!districtToFeaturesMap.has(districtH3)) {
      districtToFeaturesMap.set(districtH3, []);
    }
    districtToFeaturesMap.get(districtH3).push(feature);
    
    const districtHexagons = gridDisk(districtH3, H3_CONSTANTS.GRID_DISK_RADIUS);
    
    const districtFeatures = districtHexagons
      .filter(h3Index => !districtIndexes.has(h3Index))
      .map(h3Index => {
        districtIndexes.add(h3Index);
        const center = cellToLatLng(h3Index);
        const { lat: hexLat, lng: hexLng } = center;
        const hexBoundary = cellToBoundary(h3Index);
        const hexCoords = hexBoundary.map(coord => fromLonLat([coord[1], coord[0]]));
        
        const feature = new Feature({
          geometry: new Polygon([hexCoords])
        });
        
        feature.setProperties({
          h3Index: h3Index,
          resolution: H3_CONSTANTS.DISTRICT_RESOLUTION,
          level: 'district',
          center: [hexLng, hexLat],
          pointIndex: index + 1,
          hexagonType: 'normal'
        });
        

        
        return feature;
      });
    
    districtHexagonSource.addFeatures(districtFeatures);
  });
}


createDistrictHexagonIndexes(features);