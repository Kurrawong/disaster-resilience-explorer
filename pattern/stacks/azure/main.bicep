// Blob storage for the Area Brief display stacks, with Azure Front Door in front of it as an option.
// The page and the KG stay on the machine that runs the demo; only the release and stack files
// are read from here. See README.md in this folder.
//
//   just pattern::stacks::azure-deploy                  storage only (the raw blob test)
//   just pattern::stacks::azure-deploy true             storage and Front Door Standard
//
// The same account also holds two private containers for the text-dataset ETL: raw (each download
// as fetched) and derived (each sqlib run's output). Access is by container SAS: azure-sas.

@description('Azure region of the storage account.')
param location string = resourceGroup().location

@description('Storage account name: 3 to 24 lower-case letters and digits, unique in Azure.')
@minLength(3)
@maxLength(24)
param storageName string = 'asgsstacks${uniqueString(resourceGroup().id)}'

@description('Container that holds <release>/data/ and <release>/stacks/.')
param containerName string = 'stacks'

@description('Private container for downloads as fetched: <source>/<YYYY-MM-DD>/<file>.')
param rawContainerName string = 'raw'

@description('Private container for ETL outputs: <release>/<job>/<run id>/.')
param derivedContainerName string = 'derived'

@description('Days a deleted or overwritten blob stays recoverable (soft delete and versions).')
@minValue(1)
@maxValue(365)
param retentionDays int = 30

@description('Add Azure Front Door Standard in front of the container.')
param frontDoor bool = false

@description('Tags on every resource.')
param tags object = {
  project: 'spatial-kg-pattern'
  purpose: 'display-stack benchmark'
}

// The files are public ASGS data, read anonymously by the browser with HTTP Range requests.
resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: storageName
  location: location
  tags: tags
  kind: 'StorageV2'
  sku: { name: 'Standard_LRS' }
  properties: {
    accessTier: 'Hot'
    allowBlobPublicAccess: true
    allowSharedKeyAccess: true
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
  }
}

resource blobService 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' = {
  parent: storage
  name: 'default'
  properties: {
    // Versions and soft delete make an overwrite or a delete in raw and derived recoverable.
    // Write-once on raw comes from its SAS, which grants create but not write (azure-sas).
    isVersioningEnabled: true
    deleteRetentionPolicy: { enabled: true, days: retentionDays }
    containerDeleteRetentionPolicy: { enabled: true, days: retentionDays }
    cors: {
      corsRules: [
        {
          // The page runs on a local server (http://127.0.0.1:3070 or a tunnel), so any origin.
          allowedOrigins: [ '*' ]
          allowedMethods: [ 'GET', 'HEAD', 'OPTIONS' ]
          allowedHeaders: [ '*' ]
          exposedHeaders: [ 'Content-Range', 'Content-Length', 'Accept-Ranges', 'ETag', 'Last-Modified' ]
          maxAgeInSeconds: 3600
        }
      ]
    }
  }
}

resource container 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobService
  name: containerName
  properties: { publicAccess: 'Blob' }
}

// The ETL containers are private: no anonymous read, whatever the account allows.
resource rawContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobService
  name: rawContainerName
  properties: { publicAccess: 'None' }
}

resource derivedContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobService
  name: derivedContainerName
  properties: { publicAccess: 'None' }
}

var blobHost = '${storage.name}.blob.${environment().suffixes.storage}'

resource profile 'Microsoft.Cdn/profiles@2024-02-01' = if (frontDoor) {
  name: '${storageName}-fd'
  location: 'global'
  tags: tags
  sku: { name: 'Standard_AzureFrontDoor' }
}

resource endpoint 'Microsoft.Cdn/profiles/afdEndpoints@2024-02-01' = if (frontDoor) {
  parent: profile
  name: '${storageName}-ep'
  location: 'global'
  tags: tags
  properties: { enabledState: 'Enabled' }
}

resource originGroup 'Microsoft.Cdn/profiles/originGroups@2024-02-01' = if (frontDoor) {
  parent: profile
  name: 'blob'
  properties: {
    // One origin, so no health probe: probes would only add requests to the container.
    loadBalancingSettings: { sampleSize: 4, successfulSamplesRequired: 3, additionalLatencyInMilliseconds: 50 }
    sessionAffinityState: 'Disabled'
  }
}

resource origin 'Microsoft.Cdn/profiles/originGroups/origins@2024-02-01' = if (frontDoor) {
  parent: originGroup
  name: 'blob'
  properties: {
    hostName: blobHost
    originHostHeader: blobHost
    httpsPort: 443
    httpPort: 80
    priority: 1
    weight: 1000
    enabledState: 'Enabled'
    enforceCertificateNameCheck: true
  }
}

// Blob storage sends CORS headers only when the request has an Origin header. Front Door can cache
// an answer to a request without one and give it to a browser, which then refuses it. So Front
// Door sets the CORS headers on every answer.
resource ruleSet 'Microsoft.Cdn/profiles/ruleSets@2024-02-01' = if (frontDoor) {
  parent: profile
  name: 'cors'
}

resource corsRule 'Microsoft.Cdn/profiles/ruleSets/rules@2024-02-01' = if (frontDoor) {
  parent: ruleSet
  name: 'allowAnyOrigin'
  properties: {
    order: 1
    conditions: []
    matchProcessingBehavior: 'Continue'
    actions: [
      {
        name: 'ModifyResponseHeader'
        parameters: {
          typeName: 'DeliveryRuleHeaderActionParameters'
          headerAction: 'Overwrite'
          headerName: 'Access-Control-Allow-Origin'
          value: '*'
        }
      }
      {
        name: 'ModifyResponseHeader'
        parameters: {
          typeName: 'DeliveryRuleHeaderActionParameters'
          headerAction: 'Overwrite'
          headerName: 'Access-Control-Expose-Headers'
          value: 'Content-Range, Content-Length, Accept-Ranges, ETag, Last-Modified'
        }
      }
    ]
  }
}

resource route 'Microsoft.Cdn/profiles/afdEndpoints/routes@2024-02-01' = if (frontDoor) {
  parent: endpoint
  name: 'files'
  dependsOn: [ origin, corsRule ]
  properties: {
    originGroup: { id: originGroup.id }
    ruleSets: [ { id: ruleSet.id } ]
    supportedProtocols: [ 'Https' ]
    patternsToMatch: [ '/*' ]
    forwardingProtocol: 'HttpsOnly'
    linkToDefaultDomain: 'Enabled'
    httpsRedirect: 'Disabled'
    enabledState: 'Enabled'
    cacheConfiguration: {
      // The files carry Cache-Control from the upload; the query string never selects a file.
      queryStringCachingBehavior: 'IgnoreQueryString'
      // The tiles are gzipped inside the pmtiles, and the Parquet and FlatGeobuf reads are ranges.
      compressionSettings: { isCompressionEnabled: false }
    }
  }
}

output storageAccount string = storage.name
output container string = containerName
output blobBase string = 'https://${blobHost}/${containerName}/'
output frontDoorBase string = frontDoor ? 'https://${endpoint.properties.hostName}/${containerName}/' : ''
output rawBase string = 'https://${blobHost}/${rawContainer.name}/'
output derivedBase string = 'https://${blobHost}/${derivedContainer.name}/'
