pragma circom 2.1.6;

include "node_modules/circomlib/circuits/poseidon.circom";
include "node_modules/circomlib/circuits/mux1.circom";

template MerkleTreeChecker(levels) {
    signal input leaf;
    signal input root;
    signal input pathElements[levels];
    signal input pathIndices[levels];

    component hashers[levels];
    component leftMux[levels];
    component rightMux[levels];
    signal levelHashes[levels + 1];
    levelHashes[0] <== leaf;

    for (var i = 0; i < levels; i++) {
        pathIndices[i] * (pathIndices[i] - 1) === 0;

        leftMux[i] = Mux1();
        leftMux[i].s <== pathIndices[i];
        leftMux[i].c[0] <== levelHashes[i];
        leftMux[i].c[1] <== pathElements[i];

        rightMux[i] = Mux1();
        rightMux[i].s <== pathIndices[i];
        rightMux[i].c[0] <== pathElements[i];
        rightMux[i].c[1] <== levelHashes[i];

        hashers[i] = Poseidon(2);
        hashers[i].inputs[0] <== leftMux[i].out;
        hashers[i].inputs[1] <== rightMux[i].out;
        levelHashes[i + 1] <== hashers[i].out;
    }

    root === levelHashes[levels];
}
