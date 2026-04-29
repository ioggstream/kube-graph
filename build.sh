#!/bin/bash
set -e
rm -rf dist && mkdir dist
docker build -t kube-graph-build . --no-cache
docker run -u $(id -u):$(id -g) --rm -v "$PWD/dist:/out" kube-graph-build
