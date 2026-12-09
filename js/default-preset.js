/* Default look (exported from mccandy). */
export const DEFAULT_PRESET = {
  "view": {
    "fov": 30,
    "roll": 0,
    "aspect": "1:1",
    "bgMode": "gradient",
    "bg1": "#1d3272",
    "bg2": "#0b235b",
    "bgAngle": 277,
    "mode": "camera",
    "grid": true
  },
  "cam": {
    "x": 2.7063633961448716,
    "y": 2.970303445289174,
    "z": 2.853468248309793,
    "tx": 0.11716683036731224,
    "ty": 1.3073366951799759,
    "tz": 0.24611009548643076
  },
  "model": {
    "slim": true,
    "rotX": 0,
    "rotY": -20,
    "rotZ": 0,
    "posX": 0,
    "posY": 0.048,
    "posZ": 0
  },
  "pose": {
    "head": [
      4.287,
      -4.802,
      -3.413
    ],
    "body": [
      7.48,
      20.022,
      -0.732
    ],
    "armR": [
      38,
      0,
      4
    ],
    "armL": [
      -43.342,
      -4.749,
      4.996
    ],
    "legR": [
      -32,
      0,
      0
    ],
    "legL": [
      32,
      0,
      0
    ]
  },
  "offs": {
    "head": [
      0,
      0,
      0
    ],
    "body": [
      0,
      0,
      0
    ],
    "armR": [
      0,
      -0.032,
      -0.056
    ],
    "armL": [
      0.001,
      -0.08,
      0.06
    ],
    "legR": [
      0.07,
      0,
      0.192
    ],
    "legL": [
      -0.027,
      -0.103,
      -0.074
    ]
  },
  "ambient": {
    "color": "#4d3fb0",
    "intensity": 0.3
  },
  "wrap": 0.05,
  "glowPower": 2,
  "rimPower": 3,
  "viewDep": 0.6,
  "glowBg": 0.6,
  "shadow": {
    "opacity": 0.83,
    "gradient": 0.85,
    "fade": 0.35,
    "soft": 0.5,
    "floor": true,
    "floorOpacity": 0.55,
    "color": "#05050d"
  },
  "lights": [
    {
      "id": 1,
      "type": "point",
      "name": "Key",
      "enabled": true,
      "shadow": true,
      "color": "#fff0dc",
      "intensity": 1.8,
      "distance": 12,
      "x": -0.549,
      "y": 3.381,
      "z": 2.469,
      "glow": 1.6,
      "glowRadius": 3.4,
      "tint": 0.5,
      "inner": 0.9,
      "cone": 35,
      "penumbra": 0.4
    },
    {
      "id": 2,
      "type": "point",
      "name": "Rim",
      "enabled": true,
      "shadow": false,
      "color": "#2de2e6",
      "intensity": 0,
      "distance": 10,
      "x": 3.157,
      "y": 2.08,
      "z": -2.241,
      "glow": 0.3,
      "glowRadius": 2.5,
      "tint": 0,
      "inner": 2.2,
      "cone": 35,
      "penumbra": 0.4
    },
    {
      "id": 3,
      "type": "point",
      "name": "Fill",
      "enabled": true,
      "shadow": false,
      "color": "#9a7bff",
      "intensity": 0.6,
      "distance": 10,
      "x": -2.21,
      "y": 2.41,
      "z": 0.403,
      "glow": 0,
      "glowRadius": 2.5,
      "tint": 0.5,
      "inner": 0.4,
      "cone": 35,
      "penumbra": 0.4
    }
  ],
  "line": {
    "on": true,
    "width": 5.9,
    "opacity": 0.47,
    "color": "#ffffff",
    "tint": 0.29,
    "auto": true,
    "angle": 135,
    "inner": true
  },
  "bloom": {
    "strength": 0,
    "threshold": 1,
    "radius": 5
  },
  "cc": {
    "tone": false,
    "exposure": -0.04,
    "contrast": 1.08,
    "saturation": 0.91,
    "vibrance": 0.38,
    "hue": 0,
    "temp": -0.45,
    "tint": 0,
    "gamma": 1.1,
    "vignette": 0.25
  }
};
