pragma circom 2.1.6;

include "node_modules/circomlib/circuits/poseidon.circom";
include "node_modules/circomlib/circuits/mimcsponge.circom";
include "merkle.circom";

// Spending note: commitment = Poseidon(secret, amount, asset_id)
// Nullifier = Poseidon(secret, payment_id_hash)
// Proves note is in pool Merkle tree and public outputs match payment intent.

template Withdraw(levels) {
    signal input secret;
    signal input pathElements[levels];
    signal input pathIndices[levels];

    signal input merkle_root;
    signal input nullifier;
    signal input recipient_hash;
    signal input amount;
    signal input payment_id_hash;
    signal input asset_id;

    component commitmentHasher = Poseidon(3);
    commitmentHasher.inputs[0] <== secret;
    commitmentHasher.inputs[1] <== amount;
    commitmentHasher.inputs[2] <== asset_id;
    signal commitment <== commitmentHasher.out;

    component nullifierHasher = Poseidon(2);
    nullifierHasher.inputs[0] <== secret;
    nullifierHasher.inputs[1] <== payment_id_hash;
    nullifierHasher.out === nullifier;

    component tree = MerkleTreeChecker(levels);
    tree.leaf <== commitment;
    tree.root <== merkle_root;
    for (var i = 0; i < levels; i++) {
        tree.pathElements[i] <== pathElements[i];
        tree.pathIndices[i] <== pathIndices[i];
    }

    // Public binding outputs are enforced by public signals above.
    // recipient_hash and amount are public inputs verified by the verifier contract.
    signal output recipient_hash_out <== recipient_hash;
    signal output amount_out <== amount;
    signal output payment_id_hash_out <== payment_id_hash;
    signal output asset_id_out <== asset_id;
}

component main {public [merkle_root, nullifier, recipient_hash, amount, payment_id_hash, asset_id]} = Withdraw(20);
