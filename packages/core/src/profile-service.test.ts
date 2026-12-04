import { memoryService } from './test-support/memory-store.js';
import { describeProfileService } from './test-support/service-contract.js';

describeProfileService('the in-memory store', () => memoryService());
