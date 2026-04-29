#!/bin/bash
rm -rf dist && mkdir dist
docker build -t kube-graph-build .
docker run -u $(id -u):$(id -g) --rm -v "$PWD/dist:/out" kube-graph-build
