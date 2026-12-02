@props(['scene'])
{{-- A scroll-driven scene (public/{scene}-scene.js) in a service page's right column. The script reads
     the scroll through the nearest [data-scene] element, here the whole body section. --}}
<canvas role="img" aria-label="{{ $scene->altText() }}"></canvas>
<script src="/{{ $scene->value }}-scene.js?v={{ filemtime(public_path($scene->value.'-scene.js')) }}" defer></script>
