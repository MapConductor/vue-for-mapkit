# @mapconductor/vue-for-mapkit

Apple MapKit JS provider for the MapConductor Vue SDK. The map logic is
`@mapconductor/js-for-mapkit`; this package adds `<MapKitMapView>` and `useMapKitViewState()`.

```vue
<script setup lang="ts">
import { createGeoPoint, createMapCameraPosition } from '@mapconductor/js-sdk-core';
import { Marker } from '@mapconductor/js-sdk-vue';
import { MapKitMapDesign, MapKitMapView, useMapKitViewState } from '@mapconductor/vue-for-mapkit';

const center = createGeoPoint({ latitude: 35.681, longitude: 139.767 });
const state = useMapKitViewState({
  token: import.meta.env.VITE_MAPKIT_TOKEN,
  mapDesignType: MapKitMapDesign.Standard,
  cameraPosition: createMapCameraPosition({ position: center, zoom: 12 }),
});
</script>

<template>
  <MapKitMapView :state="state" style="height: 400px" @map-loaded="() => console.log('ready')">
    <Marker :position="center" />
  </MapKitMapView>
</template>
```

Same props as react-for-mapkit's `MapKitMapView`, except: `class` / `style`
go on the outer element (no `className` / `containerStyle`), callbacks can be
written as `@map-click`, `@camera-move-end`, ..., and the children are the
default slot. A full example is in `../examples/basic` (`?provider=mapkit`).
