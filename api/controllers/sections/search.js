module.exports = {
  friendlyName: 'Search',

  description: 'Search',

  inputs: {
    text: {
      description: 'text',
      type: 'string',
    },
    isFullTextSearch: {
      description: 'isFullTextSearch',
      type: 'boolean',
    },
    title: {
      description: 'title',
      type: 'string',
    },
    isAscending: {
      description: 'isAscending',
      type: 'boolean',
    },
    startDate: {
      description: 'startDate',
      type: 'string',
    },
    endDate: {
      description: 'endDate',
      type: 'string',
    },
    includeTags: {
      description: 'includeTags',
      type: 'ref',
    },
    excludeTags: {
      description: 'excludeTags',
      type: 'ref',
    },
    fetchType: {
      type: 'string',
    },
    videoUrl: {
      type: 'string',
    },
    lastUrl: {
      type: 'string',
    },
    lastFtsIndex: {
      type: 'number',
    },
    fetchAll: {
      type: 'boolean',
    },
  },

  exits: {
    success: {
      responseType: 'inertia',
    },
  },

  fn: async function ({
    text,
    isFullTextSearch,
    title,
    isAscending,
    startDate,
    endDate,
    includeTags,
    excludeTags,
    fetchType,
    videoUrl,
    lastUrl,
    lastFtsIndex,
    fetchAll,
  }) {
    const props = {
      // Raw text until the query parses; then the canonical query with legacy filters folded in.
      searchParams: { text, isFullTextSearch, isAscending },
      tags: sails.hooks['db-refresh'].getTags(),
    };
    const {
      sanitizeInput,
      getSubtitleSearchResults,
      getFTSSearchResults,
      getTextSearchResults,
      getVideoSearchResults,
    } = require('../../utils/dbUtils');
    const { FETCH_SIZE, FETCH_TYPE } = require('../../../shared/constants');
    let resolved = false;
    try {
      const params = await sanitizeInput({
        text,
        isFullTextSearch,
        title,
        isAscending,
        startDate,
        endDate,
        includeTags,
        excludeTags,
        fetchSize: FETCH_SIZE,
        fetchAll,
        lastUrl,
        videoUrl,
        lastFtsIndex,
      });
      props.searchParams = { text: params.canonicalText, isFullTextSearch, isAscending };
      resolved = true;
      const hasFilters =
        !!params.title ||
        !!params.startDate ||
        !!params.endDate ||
        params.includeTags.length > 0 ||
        params.excludeTags.length > 0;
      if (fetchType === FETCH_TYPE.SUBTITLE) {
        props.subtitleResult = await getSubtitleSearchResults(params);
        if (fetchAll) props.allSubtitlesFetched = true;
      } else if (params.hasText) {
        if (isFullTextSearch) {
          props.searchResult = await getFTSSearchResults(params);
        } else {
          props.searchResult = await getTextSearchResults(params);
        }
        if (new Set(props.searchResult.map((r) => r.groupId)).size < FETCH_SIZE) {
          props.noMoreResultsToFetch = true;
        }
      } else if (text !== undefined || hasFilters) {
        // Filter-only queries list videos.
        props.searchResult = await getVideoSearchResults(params);
        if (new Set(props.searchResult.map((r) => r.groupId)).size < FETCH_SIZE) {
          props.noMoreResultsToFetch = true;
        }
      }
      return { page: 'sections/search', props };
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : err;
      sails.log.error(errorMsg);
      props.fatalError = errorMsg;
      if (!resolved) {
        // The query was rejected but keep the legacy filter params so they're still applied
        const { appendLegacyFilters } = require('../../utils/searchCompile');
        const legacy = { title, startDate, endDate, includeTags, excludeTags };
        props.searchParams.text = appendLegacyFilters(text, legacy) || text;
      }
      return { page: 'sections/search', props };
    }
  },
};
