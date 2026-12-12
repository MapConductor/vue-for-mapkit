import {
  defineComponent,
  h,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  toRaw,
  type PropType,
} from 'vue';
import {
  MapViewScope,
  MarkerAnimationLayer,
  MapAttributionOverlay,
  InfoBubbleOverlay,
  createMapContextValue,
  mapViewBaseProps,
  provideMapContext,
  provideMapServiceRegistry,
  provideMapViewScope,
  type DefaultSlot,
  type InfoBubbleEntry,
  type MapViewBaseProps,
  type SdkComponent,
} from '@mapconductor/js-sdk-vue';
import {
  useMapViewStyle,
  useCameraRestriction,
  useMapUISettings,
  usePolylineTilingOptions,
  useCircleTilingOptions,
  useMarkerRenderingSupport,
} from '@mapconductor/js-sdk-vue/internal';
import {
  type GeoPoint,
  type GeoRectBounds,
  type MapCameraPosition,
  type MarkerAnimationOverlayEntry,
  type MarkerTilingOptions,
  type PolylineTilingOptions,
  type CircleTilingOptions,
  type OverlayCollector,
  type MapViewControllerInterface,
  mapViewStateInternal,
  RasterTilePreferenceKey,
  markerIconExtentPx,
} from '@mapconductor/js-sdk-core';
import {
  MapKitProvider,
  type MapKitConfig,
  type MapKitViewController,
  type MapKitViewStateInterface,
} from '@mapconductor/js-for-mapkit';

const MISSING_TOKEN_MESSAGE =
  'A MapKit JS authorization token is required. Set token via useMapKitViewState({ token }).';

/**
 * Props of `<MapKitMapView>`. Same names and meaning as react-for-mapkit's
 * `MapKitMapViewProps`, except that `class` and `style` (attributes) go on
 * the outer element instead of `className` / `style` / `containerStyle`, and
 * the children are the default slot.
 */
export interface MapKitMapViewProps extends MapViewBaseProps<MapKitViewStateInterface> {
  markerTilingOptions?: MarkerTilingOptions;
  /**
   * When to draw polylines as raster tiles ({@link PolylineTilingOptions.Default} if omitted).
   * Read when the map is created; a later value applies from the next time the polylines are
   * handed to the map.
   */
  polylineTilingOptions?: PolylineTilingOptions;
  /**
   * When to draw circles as raster tiles ({@link CircleTilingOptions.Default} if omitted).
   * Read when the map is created; a later value applies from the next time the circles are
   * handed to the map.
   */
  circleTilingOptions?: CircleTilingOptions;
  minZoom?: number;
  maxZoom?: number;
  /** Restricts panning so the camera center cannot leave this rectangle. */
  restrictBounds?: GeoRectBounds;
  onError?: (error: Error) => void;
}

const fill = { width: '100%', height: '100%' } as const;
const overlayLayer = {
  position: 'absolute',
  inset: 0,
  pointerEvents: 'none',
  overflow: 'hidden',
} as const;
const alertStyle = {
  position: 'absolute',
  inset: 0,
  zIndex: 1000,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: '24px',
  boxSizing: 'border-box',
  background: '#fff',
  color: '#b91c1c',
  fontFamily: 'sans-serif',
  textAlign: 'center',
} as const;

/**
 * Apple MapKit JS map view. Port of react-for-mapkit's `MapKitMapView` (itself
 * the web port of MapKitMapView.swift): the map and its controller come from
 * js-for-mapkit; this file only wires them to Vue, with the same steps in the
 * same order as the React view.
 */
export const MapKitMapView = defineComponent({
  name: 'MapKitMapView',
  props: {
    ...mapViewBaseProps<MapKitViewStateInterface>(),
    markerTilingOptions: Object as PropType<MarkerTilingOptions>,
    polylineTilingOptions: Object as PropType<PolylineTilingOptions>,
    circleTilingOptions: Object as PropType<CircleTilingOptions>,
    minZoom: Number,
    maxZoom: Number,
    restrictBounds: Object as PropType<GeoRectBounds>,
    onError: Function as PropType<(error: Error) => void>,
  },
  setup(props, { slots }) {
    // The view owns its state for its lifetime. The React view re-creates the
    // map when `state.token` changes; that field is readonly, so
    // creating the map once on mount is the same thing.
    const state = toRaw(props.state);

    const container = ref<HTMLDivElement | null>(null);
    const provider = new MapKitProvider();
    const scope = new MapViewScope();
    const controller = shallowRef<MapViewControllerInterface | null>(null);
    const typedController = shallowRef<MapKitViewController | null>(null);
    const bubbleEntries = shallowRef<InfoBubbleEntry[]>([]);
    const animationEntries = shallowRef<MarkerAnimationOverlayEntry[]>([]);
    const cameraTick = shallowRef(0);
    const initializationError = shallowRef<Error | null>(null);
    const missingToken = !state.token?.trim();
    const bridgeUnsubs: (() => void)[] = [];
    let cancelled = false;

    const context = createMapContextValue({ controller: null, isReady: false, isLoaded: false, state });
    provideMapContext(context);
    provideMapViewScope(scope);
    provideMapServiceRegistry(state.serviceRegistry);

    // 地図の見た目。何が起きるかはこのバックエンドが宣言した能力で決まる。
    useMapViewStyle(state, controller, () => props.mapStyle, () => props.onStyleDiagnostics);

    onMounted(() => {
      if (!container.value) return;

      const resolvedToken = state.token?.trim();
      if (!resolvedToken) {
        const error = new Error(MISSING_TOKEN_MESSAGE);
        initializationError.value = error;
        props.onError?.(error);
        return;
      }

      initializationError.value = null;

      const config: MapKitConfig = {
        container: container.value,
        token: resolvedToken,
        initCameraPosition: state.cameraPosition,
        mapDesignType: state.mapDesignType,
        markerTilingOptions: props.markerTilingOptions,
        polylineTilingOptions: props.polylineTilingOptions,
        circleTilingOptions: props.circleTilingOptions,
        minZoom: props.minZoom,
        maxZoom: props.maxZoom,
        restrictBounds: props.restrictBounds,
      };

      provider
        .initialize(config)
        .then((ctrl) => {
          if (cancelled) return;
          const typed = ctrl as MapKitViewController;

          mapViewStateInternal(state).setController(ctrl);
          // A design change redraws what the camera overlays read from the design
          // (its attribution), as a camera change does.
          mapViewStateInternal(state).setMapDesignTypeChangeListener(() => { cameraTick.value++; });
          mapViewStateInternal(state).setCameraPositionChangeListener(() => {
            cameraTick.value++;
          });
          controller.value = ctrl;
          context.controller = ctrl;
          typedController.value = typed;

          ctrl.setCameraMoveStartListener((camera: MapCameraPosition) => {
            mapViewStateInternal(state).updateCameraPosition(camera);
            props.onCameraMoveStart?.(camera);
          });
          ctrl.setCameraMoveListener((camera: MapCameraPosition) => {
            mapViewStateInternal(state).updateCameraPosition(camera);
            props.onCameraMove?.(camera);
            cameraTick.value++;
          });
          ctrl.setCameraMoveEndListener((camera: MapCameraPosition) => {
            mapViewStateInternal(state).updateCameraPosition(camera);
            props.onCameraMoveEnd?.(camera);
            cameraTick.value++;
          });
          ctrl.setMapClickListener((point: GeoPoint) => props.onMapClick?.(point));
          ctrl.setMapLongClickListener((point: GeoPoint) => props.onMapLongClick?.(point));
          ctrl.setMapInitializedListener(() => {
            const initialCamera = typedController.value?.getCameraPosition() ?? null;
            // 地図が出来た時点の実カメラ（visibleRegion 込み）を state へ流し込む。
            if (initialCamera) mapViewStateInternal(state).updateCameraPosition(initialCamera);
            context.isLoaded = true;
            props.onMapLoaded?.(state);
            cameraTick.value++;
          });

          const registry = scope.buildRegistry();
          for (const overlay of registry.getAll()) {
            bridgeUnsubs.push(overlay.subscribe((data) => {
              overlay.render(data, ctrl).catch(console.error);
            }));
          }

          bridgeUnsubs.push(scope.bubbleCollector.subscribe((map) => {
            bubbleEntries.value = Array.from(map.values());
          }));

          typed.setMarkerAnimationOverlayHost(scope.markerAnimationStore.start);
          bridgeUnsubs.push(() => typedController.value?.setMarkerAnimationOverlayHost(null));
          bridgeUnsubs.push(scope.markerAnimationStore.subscribe((entries) => {
            animationEntries.value = entries;
          }));

          const c = ctrl as unknown as Record<string, (s: never) => unknown>;
          const setupUpdateHandler = <S extends { id: string }>(
            collector: OverlayCollector<S>,
            hasMethod: string,
            updateMethod: string,
            onUpdated?: () => void,
          ) => {
            collector.setUpdateHandler((updated) => {
              if ((c[hasMethod] as (s: S) => boolean)?.(updated)) {
                void (c[updateMethod] as (s: S) => Promise<void>)?.(updated);
                onUpdated?.();
              }
            });
            bridgeUnsubs.push(() => collector.setUpdateHandler(null));
          };

          setupUpdateHandler(scope.markerCollector, 'hasMarker', 'updateMarker', () => { cameraTick.value++; });
          setupUpdateHandler(scope.circleCollector, 'hasCircle', 'updateCircle');
          setupUpdateHandler(scope.polylineCollector, 'hasPolyline', 'updatePolyline');
          setupUpdateHandler(scope.polygonCollector, 'hasPolygon', 'updatePolygon');
          setupUpdateHandler(scope.groundImageCollector, 'hasGroundImage', 'updateGroundImage');
          setupUpdateHandler(scope.rasterLayerCollector, 'hasRasterLayer', 'updateRasterLayer');

          context.isReady = true;
        })
        .catch((error) => {
          if (cancelled) return;
          console.error('Failed to initialize MapKit:', error);
          const initError = error instanceof Error ? error : new Error(String(error));
          initializationError.value = initError;
          props.onError?.(initError);
        });
    });

    onBeforeUnmount(() => {
      cancelled = true;
      mapViewStateInternal(state).setMapDesignTypeChangeListener(null);
      mapViewStateInternal(state).setCameraPositionChangeListener(null);
      mapViewStateInternal(state).setController(null);
      typedController.value = null;
      bridgeUnsubs.forEach((unsub) => unsub());
      bridgeUnsubs.length = 0;
      provider.destroy();
    });

    useMapUISettings(state, controller);
    usePolylineTilingOptions(controller, () => props.polylineTilingOptions);
    useCircleTilingOptions(controller, () => props.circleTilingOptions);
    // マップ生成時 config だけでなく、prop の変化にも追随させる（android-sdk 相当）。
    useCameraRestriction(controller, () => ({
      cameraRestriction: props.cameraRestriction,
      restrictBounds: props.restrictBounds,
      minZoom: props.minZoom,
      maxZoom: props.maxZoom,
    }));

    // マーカー描画 capability をこのマップのサービスレジストリへ登録する。
    useMarkerRenderingSupport(state, scope, controller);

    // MapKit JS lays TileOverlay images out on a 256 CSS-pixel grid. Letting
    // vector tiles use the shared 512-pixel default makes MapKit request the
    // next zoom level, so labels and roads appear half-sized compared with
    // MapLibre at the same unified camera zoom.
    state.serviceRegistry.put(RasterTilePreferenceKey, { preferredTileSize: 256 });
    onBeforeUnmount(() => {
      state.serviceRegistry.remove(RasterTilePreferenceKey);
    });

    // Everything that moves with the camera, in a component of its own, so a
    // camera tick re-renders only this part and leaves the app's slot alone.
    const CameraOverlays = defineComponent({
      name: 'MapKitCameraOverlays',
      setup() {
        return () => {
          void cameraTick.value;
          const typed = typedController.value;
          return [
            h(MapAttributionOverlay, {
              scope,
              camera: state.cameraPosition,
              designAttributionRules: state.mapDesignType.attributionRules,
            }),
            animationEntries.value.length > 0 && typed
              ? h(MarkerAnimationLayer, {
                  entries: animationEntries.value,
                  resolveScreenOffset: (entry) => typed.holder.toScreenOffset(entry.state.position),
                })
              : null,
            bubbleEntries.value.length > 0 && typed
              ? h('div', { style: overlayLayer }, bubbleEntries.value.map((entry) => {
                  const screenOffset = typed.holder.toScreenOffset(entry.positionProvider());
                  if (!screenOffset) return null;
                  const icon = entry.icon;
                  return h(
                    InfoBubbleOverlay,
                    {
                      key: entry.id,
                      positionOffset: screenOffset,
                      iconSize: markerIconExtentPx(icon),
                      iconOffset: icon ? icon.anchor : { x: 0.5, y: 0.5 },
                      infoAnchorOffset: icon ? icon.infoAnchor : { x: 0.5, y: 0.5 },
                      tailOffset: entry.tailOffset,
                      bubbleStyle: { pointerEvents: 'auto' },
                    },
                    { default: () => [entry.content()] },
                  );
                }))
              : null,
          ];
        };
      },
    });

    return () =>
      h('div', { style: { position: 'relative', ...fill } }, [
        h('div', { ref: container, style: fill }),
        missingToken || initializationError.value
          ? h('div', { role: 'alert', style: alertStyle }, missingToken ? MISSING_TOKEN_MESSAGE : initializationError.value?.message)
          : null,
        h(CameraOverlays),
        slots.default?.(),
      ]);
  },
}) as unknown as SdkComponent<MapKitMapViewProps, DefaultSlot>;
