# Build dan pemeriksaan pilot atcell-ops.
# Binary hasil build ditaruh di folder ini dan sudah di-gitignore;
# untuk diserahkan ke VPS, pindahkan dengan checksum dari target
# "release" supaya operator bisa mencocokkan yang diterima.

GIT_SHA := $(shell git rev-parse --short HEAD 2>/dev/null || echo dev)
VERSION := $(GIT_SHA)

.PHONY: build test vet fmt-check check checksum clean

build:
	go build -ldflags "-X main.version=$(VERSION)" -o atcell-ops ./cmd/atcell-ops

test:
	go test ./...

vet:
	go vet ./...

fmt-check:
	@test -z "$$(gofmt -l cmd)" || { echo "gofmt kotor:"; gofmt -l cmd; exit 1; }

check: fmt-check vet test build

checksum: build
	sha256sum atcell-ops

clean:
	rm -f atcell-ops
