import spec from './generated/openapi.json'

// The server's text caps, from the OpenAPI document tapir writes out of the backend's `Limits`.
const schemas = spec.components.schemas
export const limits = {
  name: schemas.JoinRequest.properties.name.maxLength,
  issue: schemas.EditIssueRequest.properties.issue.maxLength
}
