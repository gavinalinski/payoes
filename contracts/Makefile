all: test build

test:
	bash ../scripts/test-contracts.sh

build:
	stellar contract build --package payoes
	stellar contract build --package payoes-shielded-pool
