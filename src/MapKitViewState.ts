import { useObservedMapViewState } from '@mapconductor/js-sdk-vue/internal';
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
 * `reactive()` (a deep proxy would wrap the map controller it holds).
 * `state.cameraPosition`, `state.mapDesignType` and `state.uiSettings` are
 * reactive reads all the same: a template that reads one follows the map.
 */
export function useMapKitViewState(params: MapKitViewStateParams = {}): MapKitViewStateInterface {
  return useObservedMapViewState(new MapKitViewState(params));
}
