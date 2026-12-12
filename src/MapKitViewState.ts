import {
  MapKitViewState,
  type MapKitViewStateInterface,
  type MapKitViewStateParams,
} from '@mapconductor/js-for-mapkit';

/**
 * Creates the view state for a `<MapKitMapView>`. The Vue counterpart of
 * react-for-mapkit's `useMapKitViewState`: call it once in `setup()`.
 *
 * The state is a plain object on purpose. Keep it out of `ref()` /
 * `reactive()` (a deep proxy would wrap the map controller it holds); to
 * follow the camera, use `@camera-move-end` or read `state.cameraPosition`
 * in a handler.
 */
export function useMapKitViewState(params: MapKitViewStateParams = {}): MapKitViewStateInterface {
  return new MapKitViewState(params);
}
