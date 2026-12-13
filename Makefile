.PHONY: test lint all present lab-01 lab-02 lab-03 lab-04 lab-05 lab-06 lab-07

test: lint
	go test -v ./...

lint:
	node ./scripts/lint-presentation.mjs

present:
	@echo "Opening interactive deck at http://127.0.0.1:4173"
	python3 -m http.server 4173 --bind 127.0.0.1 --directory presentation

all: lab-01 lab-02 lab-03 lab-04 lab-05 lab-06 lab-07

lab-01:
	go run ./01-cryptokey-routing/cmd

lab-02:
	go run ./02-noise-handshake/cmd

lab-03:
	go run ./03-wireguard-wall/cmd

lab-04:
	go run ./04-control-plane/cmd

lab-05:
	go run ./05-nat-traversal/cmd

lab-06:
	go run ./06-derp-and-magicsock/cmd

lab-07:
	go run ./07-tailnet-features/cmd
