#!/bin/sh
# run from inside CrowdPulse-main
rm -f frontend/src/components/cameras/IgnoreAreaEditor.tsx
rm -f backend/app/ai/perception/scene_filter.py
rm -rf backend/app/ai/perception/assets
rm -f backend/tests/unit/test_ignore_area.py backend/tests/unit/test_scene_filter.py
echo done
