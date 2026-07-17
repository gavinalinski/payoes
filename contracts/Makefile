all: test build

test:
	cargo test -p payoes
	cargo test -p payoes-shielded-pool

build:
	stellar contract build --package payoes
	stellar contract build --package payoes-shielded-pool
