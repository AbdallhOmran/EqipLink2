// Rental rules tests keep participant actions aligned with the workflow.
// Each returned action is a button the API may show to that participant.
import test from 'node:test'; import assert from 'node:assert/strict';
import { allowedActions } from '../src/domain/rentalRules.js';
test('requested actions depend on whether user owns or rents', () => { assert.deepEqual(allowedActions('requested','owner'),['accept','counter','reject']); assert.deepEqual(allowedActions('requested','renter'),['withdraw']); });
test('closed rentals have no actions', () => { assert.deepEqual(allowedActions('completed','owner'),[]); });
